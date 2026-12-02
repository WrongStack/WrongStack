import { createHash, randomUUID } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { gitOrThrow, type TribunalGit } from './git.js';
import type { ResolvedTribunalTarget } from './target.js';

/**
 * Where the reviewer reads the head side of a changeset. Its tools (`read`,
 * `grep`, `glob`) and the finding anchor check both read files from disk, so
 * when the head is a commit or the index, the working tree would contradict
 * the diff (old ranges, peer sessions' uncommitted edits). Such heads are
 * exported — never through a git worktree — into a directory of their own.
 */
export interface TribunalSnapshot {
  root: string;
  kind: 'worktree' | 'export';
  /** `scoped`: only the changed files' packages and root-level files were exported. */
  scope: 'full' | 'scoped';
  reused: boolean;
}

export interface MaterializeSnapshotOptions {
  repoRoot: string;
  /** Parent directory of exported snapshots, outside the repository. */
  snapshotsDir: string;
  /** Head-side paths the review touches: the changed files and their blast radius. */
  scopePaths: readonly string[];
  /** Export the whole tree when its blobs total at most this many bytes. */
  fullTreeMaxBytes?: number | undefined;
  /** Completed snapshots kept after this one is made. */
  keep?: number | undefined;
}

/**
 * A scoped export hides every file outside the changed packages: a judge then
 * "confirms" a symbol is missing that merely lives elsewhere, and the anchor
 * check drops a true claim citing it. Full exports are the default; scoping is
 * kept only for trees too large to copy at all.
 */
export const TRIBUNAL_FULL_TREE_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const COMPLETE_MARKER = '.tribunal-snapshot-complete';
const MANIFESTS = ['package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod', 'pom.xml'];
const STALE_PARTIAL_MS = 60 * 60 * 1000;

interface TreeEntry {
  path: string;
  size: number;
}

/** Parses `git ls-tree -r -z -l`, keeping blobs (files and symlinks), not submodules. */
export function parseLsTreeZ(stdout: string): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const record of stdout.split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    if (tab < 0) continue;
    const [, type, , size] = record.slice(0, tab).split(/\s+/);
    if (type !== 'blob') continue;
    entries.push({ path: record.slice(tab + 1), size: Number(size) || 0 });
  }
  return entries;
}

/**
 * The directories a scoped export keeps: for each path, its nearest ancestor
 * holding a package manifest, else its top-level directory.
 */
export function scopeRoots(paths: readonly string[], treePaths: ReadonlySet<string>): string[] {
  const roots = new Set<string>();
  for (const p of paths) {
    const segments = p.split('/');
    let root: string | undefined;
    for (let depth = segments.length - 1; depth >= 1; depth--) {
      const dir = segments.slice(0, depth).join('/');
      if (MANIFESTS.some((m) => treePaths.has(`${dir}/${m}`))) {
        root = dir;
        break;
      }
    }
    if (root === undefined && segments.length > 1) root = segments[0];
    if (root !== undefined) roots.add(root);
  }
  return [...roots].sort();
}

function inScope(p: string, roots: readonly string[], extra: ReadonlySet<string>): boolean {
  if (!p.includes('/')) return true; // root-level config the build and reviewer lean on
  if (extra.has(p)) return true;
  return roots.some((root) => p === root || p.startsWith(`${root}/`));
}

async function pruneSnapshots(snapshotsDir: string, keepName: string, keep: number): Promise<void> {
  let names: string[];
  try {
    names = await fsp.readdir(snapshotsDir);
  } catch {
    return;
  }
  const complete: Array<{ name: string; mtimeMs: number }> = [];
  const now = Date.now();
  for (const name of names) {
    if (name === keepName) continue;
    const dir = path.join(snapshotsDir, name);
    try {
      const stat = await fsp.stat(dir);
      if (name.startsWith('.partial-') || name.startsWith('.index-')) {
        if (now - stat.mtimeMs > STALE_PARTIAL_MS)
          await fsp.rm(dir, { recursive: true, force: true });
        continue;
      }
      if (!stat.isDirectory()) continue;
      const marker = await fsp.stat(path.join(dir, COMPLETE_MARKER)).catch(() => null);
      if (marker) complete.push({ name, mtimeMs: marker.mtimeMs });
    } catch {
      /* raced with another pruner */
    }
  }
  complete.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const { name } of complete.slice(Math.max(0, keep - 1))) {
    await fsp
      .rm(path.join(snapshotsDir, name), { recursive: true, force: true })
      .catch(() => undefined);
  }
}

/** Exports the target's head where the reviewer can read it; the working tree is used as is. */
export async function materializeHeadSnapshot(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
  options: MaterializeSnapshotOptions,
): Promise<TribunalSnapshot> {
  if (target.head.kind === 'worktree') {
    return { root: options.repoRoot, kind: 'worktree', scope: 'full', reused: true };
  }
  const treeSha = target.head.treeSha;
  const entries = parseLsTreeZ(await gitOrThrow(git, ['ls-tree', '-r', '-z', '-l', treeSha]));
  const totalBytes = entries.reduce((n, e) => n + e.size, 0);
  const full = totalBytes <= (options.fullTreeMaxBytes ?? TRIBUNAL_FULL_TREE_MAX_BYTES);

  let selected = entries.map((e) => e.path);
  let name = treeSha;
  if (!full) {
    const roots = scopeRoots(options.scopePaths, new Set(selected));
    const extra = new Set(options.scopePaths);
    selected = selected.filter((p) => inScope(p, roots, extra));
    const scopeKey = createHash('sha256')
      .update([...roots, '\0', ...[...extra].sort()].join('\n'))
      .digest('hex')
      .slice(0, 12);
    name = `${treeSha}-${scopeKey}`;
  }
  const root = path.join(options.snapshotsDir, name);
  const keep = options.keep ?? 2;
  const scope = full ? 'full' : 'scoped';

  if (await fsp.stat(path.join(root, COMPLETE_MARKER)).catch(() => null)) {
    await fsp
      .utimes(path.join(root, COMPLETE_MARKER), new Date(), new Date())
      .catch(() => undefined);
    return { root, kind: 'export', scope, reused: true };
  }

  await fsp.mkdir(options.snapshotsDir, { recursive: true });
  const token = randomUUID().slice(0, 8);
  const partial = path.join(options.snapshotsDir, `.partial-${name}-${token}`);
  const indexFile = path.join(options.snapshotsDir, `.index-${token}`);
  // A private index: the user's real index is never read or written.
  const env = { GIT_INDEX_FILE: indexFile };
  try {
    await fsp.mkdir(partial, { recursive: true });
    if (selected.length > 0) {
      await gitOrThrow(git, ['read-tree', treeSha], { env });
      const prefix = `${partial.replaceAll('\\', '/')}/`;
      await gitOrThrow(git, ['checkout-index', '-f', '-z', '--stdin', `--prefix=${prefix}`], {
        env,
        input: `${selected.join('\0')}\0`,
        timeoutMs: 120_000,
      });
    }
    await fsp.writeFile(path.join(partial, COMPLETE_MARKER), `${treeSha}\n${scope}\n`);
    try {
      await fsp.rename(partial, root);
    } catch (err) {
      // A concurrent review exported the same tree first: use theirs.
      if (!(await fsp.stat(path.join(root, COMPLETE_MARKER)).catch(() => null))) throw err;
      await fsp.rm(partial, { recursive: true, force: true });
    }
  } catch (err) {
    await fsp.rm(partial, { recursive: true, force: true }).catch(() => undefined);
    throw err;
  } finally {
    await fsp.rm(indexFile, { force: true }).catch(() => undefined);
  }
  await pruneSnapshots(options.snapshotsDir, name, keep);
  return { root, kind: 'export', scope, reused: false };
}
