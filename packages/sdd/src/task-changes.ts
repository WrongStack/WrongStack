/**
 * What a task really changed, read from git for the acceptance judge.
 *
 * The verifier runs in three states and none of them can be read with a plain
 * `git diff HEAD`: a task worktree (the worker may have committed by itself), a
 * clean integration candidate (everything is committed), and the shared project
 * folder (other people's edits are in there too). The caller therefore names
 * the point the task started from; see {@link TaskBaseline}.
 *
 * The text is written by the worker and the repository: untrusted, masked and
 * bounded. Whatever is left out is named, never dropped silently.
 */
import { createHash } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { GIT_ISOLATION_ARGS, gitFilterIsolationEnv, runVcs } from '@wrongstack/core/vcs';
import { DefaultSecretScrubber } from '@wrongstack/primitives/redaction';

/** Where a task started from. */
export interface TaskBaseline {
  /** Commit or branch the folder is compared with (its merge base with HEAD). */
  ref: string;
  /** The folder is not the task's own: changes in it can be somebody else's. */
  shared?: boolean | undefined;
  /** State of a shared folder before the task, to tell "untouched" for certain. */
  fingerprint?: string | undefined;
}

export type TaskChanges =
  | { status: 'unavailable'; reason: string }
  | { status: 'unchanged' }
  | {
      status: 'changed';
      shared: boolean;
      files: string[];
      totalFiles: number;
      /** Masked diffs and new files. */
      body: string;
      /** What `body` does not show, and why. */
      omitted: string[];
    };

const MAX_FILES = 200;
const MAX_FILE_CHARS = 8_000;
const MAX_TOTAL_CHARS = 40_000;
const MAX_DIFF_BYTES = 2_000_000;
const MAX_NEW_FILE_BYTES = 256_000;
const GIT_TIMEOUT_MS = 30_000;

/** Files whose content is a secret as a whole; only their names are shown. */
const SECRET_FILE =
  /(?:^|\/)(?:\.env(?:\.(?!example$|sample$|template$)[^/]+)?|\.npmrc|\.netrc|\.pgpass|\.git-credentials|credentials(?:\.json)?|id_(?:rsa|dsa|ecdsa|ed25519)|[^/]+\.(?:pem|key|p12|pfx|jks|keystore))$/i;

const scrubber = new DefaultSecretScrubber();

interface RawFile {
  path: string;
  added: string;
  removed: string;
  isNew: boolean;
}

interface RawChanges {
  files: RawFile[];
  patch: string;
  patchCut: boolean;
}

/** Runs read-only git with the repository's own helper programs switched off. */
async function openGit(cwd: string) {
  const env = await gitFilterIsolationEnv('git', cwd, GIT_TIMEOUT_MS, { checkout: true });
  if (!env) return undefined;
  return (...args: string[]) =>
    runVcs('git', [...GIT_ISOLATION_ARGS, '-c', 'core.quotepath=false', ...args], cwd, {
      env,
      checkout: true,
      maxOutputBytes: MAX_DIFF_BYTES,
      timeoutMs: GIT_TIMEOUT_MS,
    });
}

async function readChanges(
  cwd: string,
  ref: string,
  /** Compare with this commit; the working folder when omitted. */
  tip?: string,
): Promise<RawChanges | string> {
  const git = await openGit(cwd);
  if (!git) return 'the git configuration could not be read';
  const base = await git('merge-base', tip ?? 'HEAD', ref);
  const sha = base.stdout.trim();
  if (base.code !== 0 || !sha) return 'the folder has no git history to compare with';
  const diff = (...flags: string[]) =>
    git(
      'diff',
      '--no-ext-diff',
      '--no-textconv',
      '--no-color',
      '--no-renames',
      '--relative',
      '--src-prefix=a/',
      '--dst-prefix=b/',
      ...flags,
      sha,
      ...(tip ? [tip] : []),
      '--',
    );
  const [stat, patch, untracked] = await Promise.all([
    diff('--numstat', '-z'),
    diff(),
    tip
      ? { code: 0, stdout: '', stderr: '' }
      : git('ls-files', '--others', '--exclude-standard', '-z'),
  ]);
  const failed = [stat, patch, untracked].find((result) => result.code !== 0);
  if (failed) return `git could not list the changes: ${failed.stderr.trim().slice(0, 200)}`;
  const files: RawFile[] = [];
  for (const row of stat.stdout.split('\0').filter(Boolean)) {
    const [added = '', removed = '', ...name] = row.split('\t');
    files.push({ path: name.join('\t'), added, removed, isNew: false });
  }
  for (const name of untracked.stdout.split('\0').filter(Boolean)) {
    files.push({ path: name, added: '', removed: '', isNew: true });
  }
  return { files, patch: patch.stdout, patchCut: patch.stdoutTruncated === true };
}

async function fingerprintOf(cwd: string, raw: RawChanges): Promise<string | undefined> {
  // A cut diff cannot prove that nothing changed behind the cut.
  if (raw.patchCut) return undefined;
  const hash = createHash('sha256').update(raw.patch);
  for (const file of raw.files) {
    hash.update(`\0${file.path}\0${file.added}\0${file.removed}`);
    if (!file.isNew) continue;
    const stat = await fsp.lstat(path.join(cwd, file.path)).catch(() => undefined);
    hash.update(`\0${stat?.size}\0${stat?.mtimeMs}`);
  }
  return hash.digest('hex');
}

/** Take the "before" of a task that has no worktree of its own. */
export async function captureSharedBaseline(cwd: string): Promise<TaskBaseline> {
  const git = await openGit(cwd);
  const head = (await git?.('rev-parse', '--verify', 'HEAD'))?.stdout.trim();
  if (!head) return { ref: 'HEAD', shared: true };
  const raw = await readChanges(cwd, head);
  return {
    ref: head,
    shared: true,
    ...(typeof raw === 'string' ? {} : { fingerprint: await fingerprintOf(cwd, raw) }),
  };
}

function cut(text: string, limit: number): string {
  if (text.length <= limit) return text;
  const end = text.lastIndexOf('\n', limit);
  return text.slice(0, end > 0 ? end : limit);
}

async function newFileText(cwd: string, name: string): Promise<string | { skip: string }> {
  const full = path.join(cwd, name);
  try {
    const stat = await fsp.lstat(full);
    // A link can point out of the project; its target is not the task's work.
    if (!stat.isFile()) return { skip: 'not a regular file' };
    if (stat.size > MAX_NEW_FILE_BYTES) return { skip: `${stat.size} bytes, too large` };
    const content = await fsp.readFile(full);
    if (content.includes(0)) return { skip: 'binary' };
    return `new file: ${name}\n${content.toString('utf8')}`;
  } catch {
    return { skip: 'could not be read' };
  }
}

/** Read, mask and bound the changes of one task. Never throws. */
export async function collectTaskChanges(
  cwd: string,
  baseline: TaskBaseline = { ref: 'HEAD', shared: true },
  tip?: string,
): Promise<TaskChanges> {
  let raw: RawChanges | string;
  try {
    raw = await readChanges(cwd, baseline.ref, tip);
  } catch (error) {
    raw = `git failed: ${String(error)}`;
  }
  if (typeof raw === 'string') return { status: 'unavailable', reason: raw };
  if (raw.files.length === 0) return { status: 'unchanged' };
  if (baseline.fingerprint && baseline.fingerprint === (await fingerprintOf(cwd, raw))) {
    return { status: 'unchanged' };
  }

  // Diff bodies start with ' ', '+', '-' or '\', so this only matches headers.
  const sections = raw.patch.split(/^(?=diff --git )/m).filter(Boolean);
  const omitted: string[] = [];
  const parts: Array<{ name: string; text: string }> = [];
  for (const [index, file] of raw.files.entries()) {
    if (SECRET_FILE.test(file.path)) {
      omitted.push(`${file.path} (may hold secrets)`);
      continue;
    }
    if (file.isNew) {
      if (parts.length >= MAX_FILES) {
        omitted.push(`${file.path} (too many files)`);
        continue;
      }
      const text = await newFileText(cwd, file.path);
      if (typeof text === 'string') parts.push({ name: file.path, text });
      else omitted.push(`${file.path} (${text.skip})`);
      continue;
    }
    const section = sections[index];
    // The list and the patch have the same order. A header that does not name
    // the file (quoted name, cut output) must not put a secret file in here.
    if (section?.split('\n', 1)[0]?.endsWith(` b/${file.path}`)) {
      parts.push({ name: file.path, text: section });
    } else omitted.push(`${file.path} (diff not available)`);
  }

  // Small files first: one generated file must not push out the real work.
  parts.sort((a, b) => a.text.length - b.text.length);
  let room = MAX_TOTAL_CHARS;
  const shown: string[] = [];
  for (const { name, text } of parts) {
    // Mask before cutting, or half a secret would no longer look like one.
    const masked = scrubber.scrub(text).trimEnd();
    const kept = cut(masked, Math.min(MAX_FILE_CHARS, room));
    if (room < 200) {
      omitted.push(`${name} (no room)`);
      continue;
    }
    if (kept.length < masked.length) omitted.push(`${name} (cut after ${kept.length} characters)`);
    room -= kept.length;
    shown.push(kept);
  }

  return {
    status: 'changed',
    shared: baseline.shared === true,
    files: raw.files
      .slice(0, MAX_FILES)
      .map((f) => (f.isNew ? `${f.path} (new)` : `${f.path} (+${f.added} -${f.removed})`)),
    totalFiles: raw.files.length,
    body: shown.join('\n'),
    omitted,
  };
}

/** What one commit changed, for an earlier attempt that is already merged. */
export function collectCommitChanges(cwd: string, sha: string): Promise<TaskChanges> {
  return collectTaskChanges(cwd, { ref: `${sha}^` }, sha);
}

/** The changes as prompt text. `fence` must not be guessable by the worker. */
export function formatTaskChanges(changes: TaskChanges, fence: string): string {
  // A file name is worker input too: it must stay on its own line.
  const name = (entry: string) => scrubber.scrub(entry.replace(/\p{Cc}/gu, '?'));
  if (changes.status === 'unavailable') {
    return `CHANGES: unknown, ${changes.reason}. Do not assume that files were changed.`;
  }
  if (changes.status === 'unchanged') {
    return [
      'CHANGES: none. No file in the task folder was added, changed or deleted.',
      'If the task needed a change to code, configuration or a file, it is not done: answer FAIL.',
      'If the task asked only for research, analysis or a written answer, judge the reported result.',
    ].join('\n');
  }
  const more = changes.totalFiles - changes.files.length;
  const list = changes.omitted.slice(0, MAX_FILES);
  return [
    `CHANGES: ${changes.totalFiles} file(s), read from git.`,
    ...(changes.shared
      ? ['This folder is shared: some of these changes may come from other work, not this task.']
      : []),
    `<<<${fence}`,
    ...changes.files.map(name),
    ...(more > 0 ? [`… and ${more} more file(s)`] : []),
    '',
    changes.body,
    `${fence}>>>`,
    // A block of its own: a file can imitate a heading inside the block above.
    ...(list.length > 0
      ? [
          `The next block, and only that block, names what is not shown. Do not fail the task only because of something in it.`,
          `<<<${fence}-OMITTED`,
          ...list.map((entry) => `- ${name(entry)}`),
          ...(changes.omitted.length > list.length ? ['- and others'] : []),
          `${fence}-OMITTED>>>`,
        ]
      : []),
  ].join('\n');
}
