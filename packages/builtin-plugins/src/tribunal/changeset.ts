import * as fsp from 'node:fs/promises';
import { isIgnoredReviewNoisePath } from '../review-candidates.js';
import { resolveReviewFile } from '../review-file-read.js';
import { gitOrThrow, type TribunalGit } from './git.js';
import { diffRevisionArgs, EMPTY_TREE_SHA, type ResolvedTribunalTarget } from './target.js';

export type TribunalFileStatus =
  | 'added'
  | 'modified'
  | 'deleted'
  | 'renamed'
  | 'copied'
  | 'type_changed';

export interface TribunalChangedFile {
  path: string;
  /** Source path of a rename or copy. */
  oldPath?: string | undefined;
  status: TribunalFileStatus;
  additions: number;
  deletions: number;
  /** Unified diff for this file (`-U` context), possibly truncated. */
  patch: string;
  truncated: boolean;
}

export type TribunalSkipReason =
  | 'noise'
  | 'generated'
  | 'binary'
  | 'not_owned'
  | 'over_file_cap'
  | 'over_byte_cap';

export interface TribunalSkippedFile {
  path: string;
  reason: TribunalSkipReason;
  detail?: string | undefined;
}

export interface TribunalChangeset {
  files: TribunalChangedFile[];
  skipped: TribunalSkippedFile[];
  additions: number;
  deletions: number;
}

export interface CollectChangesetOptions {
  /** Repository root, for reading untracked working-tree files. */
  cwd: string;
  maxFiles?: number | undefined;
  /** Per-file patch cap; a longer patch is cut at a hunk boundary when possible. */
  maxPatchBytes?: number | undefined;
  /** Cap on the sum of all patches. */
  maxTotalBytes?: number | undefined;
  contextLines?: number | undefined;
}

export const TRIBUNAL_DEFAULT_MAX_FILES = 40;
export const TRIBUNAL_DEFAULT_MAX_PATCH_BYTES = 60_000;
export const TRIBUNAL_DEFAULT_MAX_TOTAL_BYTES = 400_000;
const UNTRACKED_MAX_BYTES = 256 * 1024;

interface NameStatusEntry {
  status: TribunalFileStatus;
  path: string;
  oldPath?: string | undefined;
}

const STATUS_LETTERS: Record<string, TribunalFileStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'type_changed',
};

/** Parses `git diff --name-status -z` output. */
export function parseNameStatusZ(stdout: string): NameStatusEntry[] {
  const fields = stdout.split('\0');
  const entries: NameStatusEntry[] = [];
  for (let i = 0; i < fields.length; i++) {
    const code = fields[i];
    if (!code) continue;
    const status = STATUS_LETTERS[code[0] ?? ''];
    if (!status) continue;
    if (status === 'renamed' || status === 'copied') {
      const oldPath = fields[i + 1];
      const newPath = fields[i + 2];
      i += 2;
      if (oldPath && newPath) entries.push({ status, path: newPath, oldPath });
    } else {
      const p = fields[i + 1];
      i += 1;
      if (p) entries.push({ status, path: p });
    }
  }
  return entries;
}

/** Parses `git diff --numstat -z`; binary files report `-` counts and come back as null. */
export function parseNumstatZ(stdout: string): Map<string, { add: number; del: number } | null> {
  const out = new Map<string, { add: number; del: number } | null>();
  const fields = stdout.split('\0');
  for (let i = 0; i < fields.length; i++) {
    const record = fields[i];
    if (!record) continue;
    const [add, del, inlinePath] = record.split('\t');
    if (add === undefined || del === undefined) continue;
    let p = inlinePath;
    if (p === '') {
      // Rename/copy: `add\tdel\t` NUL old NUL new.
      p = fields[i + 2];
      i += 2;
    }
    if (!p) continue;
    out.set(p, add === '-' || del === '-' ? null : { add: Number(add), del: Number(del) });
  }
  return out;
}

/** Cuts a patch to `maxBytes`, at the last hunk header that fits when there is one. */
export function truncatePatch(
  patch: string,
  maxBytes: number,
): { patch: string; truncated: boolean } {
  const limit = Number.isFinite(maxBytes) ? Math.max(0, Math.floor(maxBytes)) : 0;
  if (Buffer.byteLength(patch, 'utf8') <= limit) return { patch, truncated: false };
  let cut = patch.slice(0, limit);
  while (cut.length > 0 && Buffer.byteLength(cut, 'utf8') > limit) cut = cut.slice(0, -1);
  if (cut.length > 0) {
    const lastCode = cut.charCodeAt(cut.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) cut = cut.slice(0, -1);
  }
  const lastHunk = cut.lastIndexOf('\n@@ ');
  const firstHunk = cut.indexOf('\n@@ ');
  if (lastHunk > firstHunk && firstHunk >= 0) cut = cut.slice(0, lastHunk + 1);
  return { patch: `${cut}\n… [patch truncated by Tribunal]\n`, truncated: true };
}

/** Review order: source first, then tests, then everything else; larger churn first. */
function reviewRank(entry: NameStatusEntry, churn: number): [number, number] {
  const lower = entry.path.toLowerCase();
  const isTest =
    /(^|\/)(tests?|__tests__|spec)\//.test(lower) || /\.(test|spec)\.[^.]+$/.test(lower);
  const isSource = /\.(m?[jt]sx?|c[jt]s|rs|go|py|java|kt|swift|cs|rb|php|c|cc|cpp|h|hpp)$/.test(
    lower,
  );
  const tier = isSource && !isTest ? 0 : isTest ? 1 : 2;
  return [tier, -churn];
}

async function linguistGenerated(
  git: TribunalGit,
  baseRev: string,
  paths: readonly string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (paths.length === 0 || baseRev === EMPTY_TREE_SHA) return out;
  // Attributes come from the BASE revision's .gitattributes: a changeset that
  // marks its own files generated must not hide them from review. On failure
  // (git older than 2.40 has no --source) nothing is skipped — fail open to review.
  const result = await git(
    ['check-attr', `--source=${baseRev}`, '-z', '--stdin', 'linguist-generated'],
    { input: `${paths.join('\0')}\0` },
  );
  if (result.code !== 0) return out;
  const fields = result.stdout.split('\0');
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const value = fields[i + 2];
    if (value === 'set' || value === 'true') out.add(fields[i] as string);
  }
  return out;
}

async function untrackedAsAdded(cwd: string, rel: string): Promise<TribunalChangedFile | null> {
  let text: string;
  try {
    const abs = await resolveReviewFile(cwd, rel);
    const stat = await fsp.stat(abs);
    if (!stat.isFile() || stat.size > UNTRACKED_MAX_BYTES) return null;
    const buf = await fsp.readFile(abs);
    if (buf.includes(0)) return null;
    text = buf.toString('utf8');
  } catch {
    return null;
  }
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  const patch = [
    `diff --git a/${rel} b/${rel}`,
    'new file (untracked)',
    '--- /dev/null',
    `+++ b/${rel}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
  return {
    path: rel,
    status: 'added',
    additions: lines.length,
    deletions: 0,
    patch,
    truncated: false,
  };
}

/**
 * The files a target changes, with per-file patches, minus noise (lockfiles,
 * build output, `linguist-generated`), binaries and — for a session target —
 * paths the session did not write.
 */
export async function collectChangeset(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
  options: CollectChangesetOptions,
): Promise<TribunalChangeset> {
  const maxFiles = options.maxFiles ?? TRIBUNAL_DEFAULT_MAX_FILES;
  const maxPatchBytes = options.maxPatchBytes ?? TRIBUNAL_DEFAULT_MAX_PATCH_BYTES;
  const maxTotalBytes = options.maxTotalBytes ?? TRIBUNAL_DEFAULT_MAX_TOTAL_BYTES;
  const context = `-U${options.contextLines ?? 5}`;
  const revArgs = diffRevisionArgs(target);
  const ownedPaths =
    target.spec.kind === 'session' && target.spec.paths ? new Set(target.spec.paths) : null;
  const common = ['diff', '-M', '--no-color', '--no-ext-diff', '--no-textconv'];

  const [nameStatus, numstat] = await Promise.all([
    gitOrThrow(git, [...common, '-z', '--name-status', ...revArgs]),
    gitOrThrow(git, [...common, '-z', '--numstat', ...revArgs]),
  ]);
  const entries = parseNameStatusZ(nameStatus);
  const counts = parseNumstatZ(numstat);
  const skipped: TribunalSkippedFile[] = [];

  const untracked: string[] = [];
  if (target.head.kind === 'worktree') {
    const result = await git(['ls-files', '-z', '--others', '--exclude-standard']);
    if (result.code === 0) untracked.push(...result.stdout.split('\0').filter(Boolean));
  }

  const generated = await linguistGenerated(git, target.baseRev, [
    ...entries.map((e) => e.path),
    ...untracked,
  ]);
  const accept = (p: string): boolean => {
    if (ownedPaths && !ownedPaths.has(p)) {
      skipped.push({ path: p, reason: 'not_owned' });
      return false;
    }
    const noise = isIgnoredReviewNoisePath(p);
    if (noise) {
      skipped.push({ path: p, reason: 'noise', detail: noise });
      return false;
    }
    if (generated.has(p)) {
      skipped.push({ path: p, reason: 'generated' });
      return false;
    }
    return true;
  };

  const candidates: Array<{ entry: NameStatusEntry; add: number; del: number }> = [];
  for (const entry of entries) {
    if (!accept(entry.path)) continue;
    const count = counts.get(entry.path);
    if (count === null) {
      skipped.push({ path: entry.path, reason: 'binary' });
      continue;
    }
    candidates.push({ entry, add: count?.add ?? 0, del: count?.del ?? 0 });
  }
  candidates.sort((a, b) => {
    const [ta, ca] = reviewRank(a.entry, a.add + a.del);
    const [tb, cb] = reviewRank(b.entry, b.add + b.del);
    return ta - tb || ca - cb || a.entry.path.localeCompare(b.entry.path);
  });

  const files: TribunalChangedFile[] = [];
  let totalBytes = 0;
  for (const { entry, add, del } of candidates) {
    if (files.length >= maxFiles) {
      skipped.push({ path: entry.path, reason: 'over_file_cap' });
      continue;
    }
    const paths = entry.oldPath ? [entry.oldPath, entry.path] : [entry.path];
    const raw = await gitOrThrow(git, [...common, context, ...revArgs, '--', ...paths]);
    const { patch, truncated } = truncatePatch(raw, maxPatchBytes);
    const bytes = Buffer.byteLength(patch, 'utf8');
    if (totalBytes + bytes > maxTotalBytes) {
      skipped.push({ path: entry.path, reason: 'over_byte_cap' });
      continue;
    }
    totalBytes += bytes;
    files.push({
      path: entry.path,
      ...(entry.oldPath ? { oldPath: entry.oldPath } : {}),
      status: entry.status,
      additions: add,
      deletions: del,
      patch,
      truncated,
    });
  }

  for (const rel of untracked) {
    if (!accept(rel)) continue;
    if (files.length >= maxFiles) {
      skipped.push({ path: rel, reason: 'over_file_cap' });
      continue;
    }
    const file = await untrackedAsAdded(options.cwd, rel);
    if (!file) {
      skipped.push({ path: rel, reason: 'binary', detail: 'unreadable, binary or too large' });
      continue;
    }
    const { patch, truncated } = truncatePatch(file.patch, maxPatchBytes);
    const bytes = Buffer.byteLength(patch, 'utf8');
    if (totalBytes + bytes > maxTotalBytes) {
      skipped.push({ path: rel, reason: 'over_byte_cap' });
      continue;
    }
    totalBytes += bytes;
    files.push({ ...file, patch, truncated });
  }

  return {
    files,
    skipped,
    additions: files.reduce((n, f) => n + f.additions, 0),
    deletions: files.reduce((n, f) => n + f.deletions, 0),
  };
}
