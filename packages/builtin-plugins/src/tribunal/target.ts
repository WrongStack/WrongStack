import { gitOrThrow, type TribunalGit } from './git.js';

/**
 * What a Tribunal review covers. A changeset, never a loose file list: every
 * kind resolves to a base revision and a head the diff is taken against.
 */
export type TribunalTargetSpec =
  /** Working-tree changes against HEAD, optionally limited to the paths this session wrote. */
  | { kind: 'session'; paths?: readonly string[] | undefined }
  /** The index against HEAD: what `git commit` would record. */
  | { kind: 'staged' }
  /** `base..head`; `mergeBase` for the `base...head` form. */
  | { kind: 'range'; base: string; head: string; mergeBase?: boolean | undefined }
  /** One commit against its first parent. */
  | { kind: 'commit'; rev: string }
  /** `merge-base(base, HEAD)..HEAD`: everything this branch adds. */
  | { kind: 'branch'; base: string };

/** The head side of a changeset, and where its file contents live. */
export type TribunalHead =
  | { kind: 'commit'; rev: string; treeSha: string }
  | { kind: 'index'; treeSha: string }
  | { kind: 'worktree' };

export interface TribunalCommit {
  sha: string;
  subject: string;
  body: string;
}

export interface ResolvedTribunalTarget {
  spec: TribunalTargetSpec;
  /** Human-readable, e.g. `a1b2c3d..e4f5a6b` or `staged changes`. */
  label: string;
  /** Full base commit (or the empty tree for a root commit). */
  baseRev: string;
  head: TribunalHead;
  /** Commits the range adds, oldest first; empty for staged/session. */
  commits: TribunalCommit[];
}

/** git's well-known empty tree: the base of a repository's first commit. */
export const EMPTY_TREE_SHA = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';

const MAX_INTENT_COMMITS = 50;

export type ParsedTribunalTarget =
  | { ok: true; spec: TribunalTargetSpec }
  | { ok: false; error: string };

/**
 * Parses the target words of `/tribunal`: empty or `session`, `staged`,
 * `branch <base>`, `<a>..<b>`, `<a>...<b>`, or a single revision.
 */
export function parseTribunalTarget(words: readonly string[]): ParsedTribunalTarget {
  const [first, second, ...rest] = words;
  if (first === undefined || first === 'session') {
    return second === undefined
      ? { ok: true, spec: { kind: 'session' } }
      : { ok: false, error: `unexpected "${second}" after session` };
  }
  if (first === 'staged') {
    return second === undefined
      ? { ok: true, spec: { kind: 'staged' } }
      : { ok: false, error: `unexpected "${second}" after staged` };
  }
  if (first === 'branch') {
    if (!second) return { ok: false, error: 'branch needs a base, e.g. "branch origin/main"' };
    if (rest.length > 0) return { ok: false, error: `unexpected "${rest[0]}" after branch base` };
    return { ok: true, spec: { kind: 'branch', base: second } };
  }
  if (first === 'pr') {
    return { ok: false, error: 'pull request targets are not supported yet; use a range' };
  }
  if (second !== undefined) return { ok: false, error: `unexpected "${second}"` };
  if (first.startsWith('-')) return { ok: false, error: `"${first}" is not a revision` };
  const threeDot = first.indexOf('...');
  if (threeDot > 0) {
    const base = first.slice(0, threeDot);
    const head = first.slice(threeDot + 3) || 'HEAD';
    return { ok: true, spec: { kind: 'range', base, head, mergeBase: true } };
  }
  const twoDot = first.indexOf('..');
  if (twoDot > 0) {
    const base = first.slice(0, twoDot);
    const head = first.slice(twoDot + 2) || 'HEAD';
    return { ok: true, spec: { kind: 'range', base, head } };
  }
  return { ok: true, spec: { kind: 'commit', rev: first } };
}

async function commitSha(git: TribunalGit, rev: string): Promise<string> {
  // `--end-of-options` keeps a revision that starts with "-" from being read as a flag.
  const out = await gitOrThrow(git, [
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${rev}^{commit}`,
  ]);
  return out.trim();
}

async function treeOf(git: TribunalGit, commit: string): Promise<string> {
  return (await gitOrThrow(git, ['rev-parse', '--verify', `${commit}^{tree}`])).trim();
}

/** First parent, or the empty tree for a root commit. */
async function parentOrEmpty(git: TribunalGit, commit: string): Promise<string> {
  const result = await git(['rev-parse', '--verify', '--quiet', `${commit}^1^{commit}`]);
  return result.code === 0 ? result.stdout.trim() : EMPTY_TREE_SHA;
}

async function rangeCommits(
  git: TribunalGit,
  base: string,
  head: string,
): Promise<TribunalCommit[]> {
  const range = base === EMPTY_TREE_SHA ? [head] : [`${base}..${head}`];
  const result = await git([
    'log',
    '--reverse',
    '--no-merges',
    `--max-count=${MAX_INTENT_COMMITS}`,
    '--format=%H%x1f%s%x1f%b%x1e',
    ...range,
  ]);
  if (result.code !== 0) return [];
  const commits: TribunalCommit[] = [];
  for (const record of result.stdout.split('\x1e')) {
    const [sha, subject, body] = record.replace(/^\s+/, '').split('\x1f');
    if (!sha || !subject) continue;
    commits.push({ sha, subject, body: (body ?? '').trim() });
  }
  return commits;
}

const short = (sha: string): string => sha.slice(0, 10);

/** Resolves a target to full revisions. Throws when a revision does not exist. */
export async function resolveTribunalTarget(
  git: TribunalGit,
  spec: TribunalTargetSpec,
): Promise<ResolvedTribunalTarget> {
  switch (spec.kind) {
    case 'session': {
      const baseRev = await commitSha(git, 'HEAD');
      return { spec, label: 'session changes', baseRev, head: { kind: 'worktree' }, commits: [] };
    }
    case 'staged': {
      const baseRev = await commitSha(git, 'HEAD');
      // write-tree only adds tree objects to the object store; the index is untouched.
      const treeSha = (await gitOrThrow(git, ['write-tree'])).trim();
      return {
        spec,
        label: 'staged changes',
        baseRev,
        head: { kind: 'index', treeSha },
        commits: [],
      };
    }
    case 'commit': {
      const rev = await commitSha(git, spec.rev);
      const baseRev = await parentOrEmpty(git, rev);
      return {
        spec,
        label: `commit ${short(rev)}`,
        baseRev,
        head: { kind: 'commit', rev, treeSha: await treeOf(git, rev) },
        commits: await rangeCommits(git, baseRev, rev),
      };
    }
    case 'range': {
      const head = await commitSha(git, spec.head);
      let baseRev = await commitSha(git, spec.base);
      if (spec.mergeBase) {
        baseRev = (await gitOrThrow(git, ['merge-base', baseRev, head])).trim();
      }
      return {
        spec,
        label: `${short(baseRev)}..${short(head)}`,
        baseRev,
        head: { kind: 'commit', rev: head, treeSha: await treeOf(git, head) },
        commits: await rangeCommits(git, baseRev, head),
      };
    }
    case 'branch': {
      const head = await commitSha(git, 'HEAD');
      const base = await commitSha(git, spec.base);
      const baseRev = (await gitOrThrow(git, ['merge-base', base, head])).trim();
      return {
        spec,
        label: `branch vs ${spec.base} (${short(baseRev)}..${short(head)})`,
        baseRev,
        head: { kind: 'commit', rev: head, treeSha: await treeOf(git, head) },
        commits: await rangeCommits(git, baseRev, head),
      };
    }
  }
}

/** `git diff` arguments that compare the target's base with its head. */
export function diffRevisionArgs(target: ResolvedTribunalTarget): string[] {
  switch (target.head.kind) {
    case 'commit':
      return [target.baseRev, target.head.rev];
    case 'index':
      return ['--cached', target.baseRev];
    case 'worktree':
      return [target.baseRev];
  }
}

/** The `git show` object name of a head-side path, or null when it lives in the working tree. */
export function headObjectName(target: ResolvedTribunalTarget, path: string): string | null {
  switch (target.head.kind) {
    case 'commit':
      return `${target.head.rev}:${path}`;
    case 'index':
      return `:${path}`;
    case 'worktree':
      return null;
  }
}

/** `git grep` arguments that search the head side. */
export function grepRevisionArgs(target: ResolvedTribunalTarget): string[] {
  switch (target.head.kind) {
    case 'commit':
      return [target.head.rev];
    case 'index':
      return ['--cached'];
    case 'worktree':
      return [];
  }
}
