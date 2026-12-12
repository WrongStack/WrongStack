/**
 * Shared (multi-agent) commit candidates built through a *temporary index*.
 *
 * Agora runs of several agents touch the same repository concurrently. This
 * module lets one agent turn its working-tree edits for a scoped set of paths
 * into a commit candidate WITHOUT ever touching the repository state the user
 * sees: no porcelain `git add`, no `git commit`, no checkout, no branch move.
 * The real index and HEAD are never written.
 *
 * How it works:
 *
 * - `prepareSharedCommit()` resolves the *latest origin tip* of the target
 *   branch (`git ls-remote` against the exact remote URL captured from
 *   `origin`, then a URL fetch so the objects exist locally), builds a tree in
 *   a throwaway index (`GIT_INDEX_FILE` under the runtime cache): the origin
 *   tree everywhere, replaced by the current working-tree content for the
 *   requested paths (missing files whose path exists on origin are recorded
 *   as deletions). It then creates a dangling commit with `commit-tree`,
 *   writes an immutable review patch (`diff-tree -p -r --root` of the
 *   candidate against its base) and a JSON record into the runtime cache, and
 *   returns `{ sha, patchPath }`. An empty candidate (candidate tree equals
 *   the base tree) is refused so junk commits cannot be prepared.
 *
 * - `pushSharedCommit()` re-reads the candidate record and enforces, in
 *   order: `origin` must still resolve to the exact recorded URL
 *   (`remote-changed` otherwise); a fetch of the exact `origin/<branch>`
 *   must still sit on the candidate's base (per-path drift classification
 *   otherwise, with `ownCommits` excluded); and every commit in
 *   `origin/<branch>..HEAD` must belong to `ownCommits` (explicit user
 *   mandate — foreign local commits refuse the push even though the
 *   temp-index candidate does not include them). The push then goes to the
 *   exact recorded URL, and the result is proven by containment, not
 *   equality: a fresh fetch plus `git branch -r --contains <sha>` must list
 *   exactly `origin/<branch>`, so a concurrent writer advancing the branch
 *   after our push still verifies. The returned `remoteTip` is the fetched
 *   `origin/<branch>` tip that contains `sha`.
 *
 * Runtime artifacts (patch, record, temp index) live under the cache —
 * `~/.cache/wrongstack/agora/shared-git/<repo-key>/candidates/` by default, or the
 * `cacheDir` override (used by tests and embedders). Risky-path policy is a
 * caller concern; this module only rejects paths that are absolute, escape
 * `cwd`, are unknown to both the work tree and the base tree, or would make
 * the candidate empty.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import * as path from 'node:path';
import { runGit } from '../services/run-git.js';

/** Machine-readable failure kinds so callers can branch on the outcome. */
export type SharedGitErrorCode =
  | 'invalid-input'
  | 'git-failed'
  | 'unknown-candidate'
  | 'missing-commit'
  | 'patch-conflict'
  | 'record-conflict'
  | 'origin-advanced'
  | 'remote-mismatch'
  | 'foreign-head-commits'
  | 'remote-changed'
  | 'aborted';

/** Error with a stable `code` and structured `detail` for caller decisions. */
export class SharedGitError extends Error {
  readonly code: SharedGitErrorCode;
  readonly detail?: Readonly<Record<string, unknown>> | undefined;

  constructor(
    code: SharedGitErrorCode,
    message: string,
    detail?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'SharedGitError';
    this.code = code;
    this.detail = detail;
  }
}

/** Input for {@link prepareSharedCommit}. */
export interface PrepareSharedCommitInput {
  /** Repository to build the candidate in (must be a git work tree). */
  cwd: string;
  /** Repo-relative file paths to include; current working-tree content wins. */
  paths: readonly string[];
  /** Commit message for the candidate. */
  message: string;
  /** Commit shas this agent already created; excluded from push-time drift. */
  ownCommits?: readonly string[];
  /** Target remote branch; defaults to `origin/HEAD`, then the current branch. */
  branch?: string;
  /** Cache root override (tests/isolation); default `~/.cache/wrongstack/agora/shared-git`. */
  cacheDir?: string;
  /** Cooperative cancellation; checked around each git invocation. */
  signal?: AbortSignal | undefined;
}

/** Result of {@link prepareSharedCommit}: an immutable, reviewable candidate. */
export interface PreparedSharedCommit {
  /** Candidate commit sha (dangling object until {@link pushSharedCommit}). */
  sha: string;
  /** Immutable patch (candidate vs base) written once under the runtime cache. */
  patchPath: string;
  /** Origin tip the candidate is built on; `null` when the branch is new. */
  baseSha: string | null;
  /** Remote branch the candidate targets. */
  branch: string;
  /** Exact remote URL captured at prepare time; pushes verify against it. */
  remoteUrl: string;
}

/** Input for {@link pushSharedCommit}. */
export interface PushSharedCommitInput {
  cwd: string;
  /** Candidate sha returned by {@link prepareSharedCommit}. */
  sha: string;
  /** Own-commit shas; excluded from per-path drift classification. */
  ownCommits?: readonly string[];
  /** Cache root override; must match the one used at prepare time. */
  cacheDir?: string;
  /** Cooperative cancellation; checked around each git invocation. */
  signal?: AbortSignal | undefined;
}

/** Result of {@link pushSharedCommit}: the sha verified on the exact remote. */
export interface PushedSharedCommit {
  sha: string;
  branch: string;
  /** Exact remote URL the push and the verification query went to. */
  remoteUrl: string;
  /** Remote tip observed after the push (fetched `origin/<branch>`); `sha`
   *  itself is proven contained by it, so a concurrent writer advancing the
   *  branch after our push still verifies. */
  remoteTip: string;
}

/** Persisted candidate metadata (runtime cache, `candidates/<sha>.json`). */
export interface SharedCommitRecord {
  version: 1;
  sha: string;
  treeSha: string;
  baseSha: string | null;
  branch: string;
  remoteUrl: string;
  paths: string[];
  message: string;
  patchPath: string;
  ownCommits: string[];
  /** ISO timestamp of the prepare call. */
  createdAt: string;
}

interface GitRunOptions {
  env?: NodeJS.ProcessEnv;
  op?: string;
  signal?: AbortSignal | undefined;
}

async function run(
  cwd: string,
  args: string[],
  opts?: GitRunOptions,
): Promise<{ stdout: string; stderr: string }> {
  throwIfAborted(opts?.signal);
  const res = await raceSignal(
    runGit(args, cwd, opts?.env),
    opts?.signal,
    opts?.op ?? args[0] ?? 'git',
  );
  if (res.code !== 0) {
    const op = opts?.op ?? args[0] ?? 'git';
    const reason = (res.stderr.trim() || res.stdout.trim()).split('\n')[0];
    throw new SharedGitError('git-failed', `git ${op} failed (exit ${res.code}): ${reason}`, {
      op,
      args,
      stderr: res.stderr.trim(),
    });
  }
  return { stdout: res.stdout, stderr: res.stderr };
}

function invalid(message: string, detail?: Record<string, unknown>): SharedGitError {
  return new SharedGitError('invalid-input', message, detail);
}

async function assertWorkTree(cwd: string): Promise<void> {
  const res = await runGit(['rev-parse', '--is-inside-work-tree'], cwd);
  if (res.code !== 0 || res.stdout.trim() !== 'true') {
    throw invalid(`cwd is not inside a git work tree: ${cwd}`);
  }
}

/**
 * Normalize and contain the requested paths: absolute paths, repo-root or
 * outside-`cwd` paths are rejected. Returns forward-slash repo-relative paths
 * (deduplicated, order preserved). Risky-path *policy* stays with the caller.
 */
function normalizePaths(cwdAbs: string, paths: readonly string[]): string[] {
  if (!Array.isArray(paths)) throw invalid('paths must be an array of repo-relative strings');
  const out = new Set<string>();
  for (const raw of paths) {
    if (typeof raw !== 'string' || raw.trim() === '') {
      throw invalid(`paths must be non-empty strings, got ${JSON.stringify(raw)}`);
    }
    const p = raw.trim();
    if (path.isAbsolute(p) || /^[A-Za-z]:[\\/]/.test(p)) {
      throw invalid(`absolute paths are not allowed: ${JSON.stringify(raw)}`);
    }
    const rel = path.relative(cwdAbs, path.resolve(cwdAbs, p));
    const first = rel.split(path.sep)[0];
    if (rel === '' || first === '..' || path.isAbsolute(rel)) {
      throw invalid(`path escapes the repository: ${JSON.stringify(raw)}`);
    }
    out.add(rel.split(path.sep).join('/'));
  }
  if (out.size === 0) throw invalid('paths must contain at least one entry');
  return [...out];
}

function validateBranchName(branch: string): string {
  const bad =
    branch.length === 0 ||
    /^[\s~^:?*[\\-]/.test(branch) ||
    /[\s~^:?*[\\]/.test(branch) ||
    branch.includes('..') ||
    branch.includes('@{') ||
    branch.endsWith('.lock') ||
    branch.endsWith('/') ||
    branch.toLowerCase().startsWith('refs/');
  if (bad) throw invalid(`invalid branch name: ${JSON.stringify(branch)}`);
  return branch;
}

/** Target branch: explicit, else `origin/HEAD` short name, else current branch. */
async function resolveTargetBranch(cwd: string, explicit?: string): Promise<string> {
  if (explicit !== undefined) return validateBranchName(explicit);
  const sym = await runGit(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], cwd);
  if (sym.code === 0 && sym.stdout.trim()) {
    const short = sym.stdout.trim().replace(/^origin\//, '');
    if (short) return validateBranchName(short);
  }
  const head = await runGit(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  const cur = head.stdout.trim();
  if (head.code === 0 && cur && cur !== 'HEAD') return validateBranchName(cur);
  throw invalid(`cannot determine the target branch for ${cwd} — pass "branch" explicitly`);
}

async function getOriginUrl(cwd: string): Promise<string> {
  const res = await runGit(['remote', 'get-url', 'origin'], cwd);
  if (res.code !== 0 || res.stdout.trim() === '') {
    throw invalid('no "origin" remote is configured — shared commits require origin');
  }
  return res.stdout.trim();
}

/** Live tip of `refs/heads/<branch>` on the exact URL; `null` when absent. */
async function lsRemoteBranch(
  cwd: string,
  url: string,
  branch: string,
  signal?: AbortSignal,
): Promise<string | null> {
  const { stdout } = await run(cwd, ['ls-remote', url, `refs/heads/${branch}`], {
    op: 'ls-remote',
    signal,
  });
  const line = stdout
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.endsWith(`refs/heads/${branch}`));
  return line ? (line.split(/\s+/)[0] ?? null) : null;
}

/**
 * Fetch one branch from the `origin` remote by NAME so the remote-tracking
 * ref `refs/remotes/origin/<branch>` is updated (required for the
 * `origin/<branch>..HEAD` allowlist and the `branch -r --contains`
 * containment proof). Callers must have checked that `git remote get-url
 * origin` still equals the recorded exact URL first.
 */
async function fetchOriginBranch(cwd: string, branch: string, signal?: AbortSignal): Promise<void> {
  await run(cwd, ['fetch', '--no-tags', 'origin', `refs/heads/${branch}`], { op: 'fetch', signal });
}

interface CacheDirs {
  cacheRoot: string;
  candidatesDir: string;
}

/**
 * Runtime cache layout: `<cacheDir>/<repo-key>/candidates/`. The repo key is
 * derived from the absolute git dir so work trees and cache never collide.
 */
async function cacheDirs(explicit: string | undefined, cwd: string): Promise<CacheDirs> {
  const root = path.resolve(
    explicit ?? path.join(os.homedir(), '.cache', 'wrongstack', 'agora', 'shared-git'),
  );
  const { stdout } = await run(cwd, ['rev-parse', '--absolute-git-dir'], { op: 'rev-parse' });
  const gitDir = stdout
    .trim()
    .replace(/[\\/]+$/, '')
    .toLowerCase();
  const repoKey = createHash('sha256').update(gitDir).digest('hex').slice(0, 24);
  const cacheRoot = path.join(root, repoKey);
  const candidatesDir = path.join(cacheRoot, 'candidates');
  await fs.mkdir(candidatesDir, { recursive: true });
  return { cacheRoot, candidatesDir };
}

/**
 * Build the candidate tree in a throwaway index: base tree everywhere, the
 * requested paths replaced by working-tree content (or recorded as deletions
 * when the file is gone from disk but present in the base tree).
 */
async function buildCandidateTree(
  cwd: string,
  baseSha: string | null,
  paths: readonly string[],
  tmpDir: string,
): Promise<string> {
  const env = { GIT_INDEX_FILE: path.join(tmpDir, 'index') };
  if (baseSha) {
    await run(cwd, ['read-tree', baseSha], { env, op: 'read-tree' });
  } else {
    await run(cwd, ['read-tree', '--empty'], { env, op: 'read-tree' });
  }
  for (const p of paths) {
    if (existsSync(path.join(cwd, p))) {
      await run(cwd, ['update-index', '--add', '--', p], { env, op: 'update-index' });
    } else if (baseSha) {
      const inBase = await run(cwd, ['ls-tree', baseSha, '--', p], { op: 'ls-tree' });
      if (inBase.stdout.trim() === '') {
        throw invalid(`path is neither in the work tree nor on origin: ${p}`);
      }
      await run(cwd, ['update-index', '--force-remove', '--', p], { env, op: 'update-index' });
    } else {
      throw invalid(`path is neither in the work tree nor on origin: ${p}`);
    }
  }
  const { stdout } = await run(cwd, ['write-tree'], { env, op: 'write-tree' });
  return stdout.trim();
}

/**
 * Write once, ever: an existing file with equal content is kept untouched,
 * different content is an immutability violation.
 */
async function writeFileOnce(file: string, content: string, what: string): Promise<void> {
  let existing: string | null = null;
  try {
    existing = await fs.readFile(file, 'utf8');
  } catch {
    existing = null;
  }
  if (existing !== null && existing !== content) {
    throw new SharedGitError(
      'patch-conflict',
      `${what} already exists with different content: ${file}`,
      { file },
    );
  }
  if (existing === null) await fs.writeFile(file, content, 'utf8');
}

const RECORD_CORE_FIELDS = [
  'treeSha',
  'baseSha',
  'branch',
  'remoteUrl',
  'message',
  'patchPath',
] as const;

async function writeRecord(candidatesDir: string, record: SharedCommitRecord): Promise<void> {
  const file = path.join(candidatesDir, `${record.sha}.json`);
  let existingText: string | null = null;
  try {
    existingText = await fs.readFile(file, 'utf8');
  } catch {
    existingText = null;
  }
  if (existingText !== null) {
    let existing: SharedCommitRecord;
    try {
      existing = JSON.parse(existingText) as SharedCommitRecord;
    } catch {
      throw new SharedGitError('record-conflict', `candidate record is malformed: ${file}`, {
        file,
      });
    }
    const same =
      RECORD_CORE_FIELDS.every((f) => existing[f] === record[f]) &&
      JSON.stringify(existing.paths) === JSON.stringify(record.paths);
    if (!same) {
      throw new SharedGitError(
        'record-conflict',
        `candidate ${record.sha} is already recorded with different metadata: ${file}`,
        { file, sha: record.sha },
      );
    }
    return;
  }
  await fs.writeFile(file, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
}

async function readRecord(candidatesDir: string, sha: string): Promise<SharedCommitRecord> {
  const file = path.join(candidatesDir, `${sha}.json`);
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch {
    throw new SharedGitError(
      'unknown-candidate',
      `no prepared shared-commit candidate for ${sha} — call prepareSharedCommit first`,
      { file, sha },
    );
  }
  const record = JSON.parse(text) as SharedCommitRecord;
  if (record?.version !== 1 || record.sha !== sha) {
    throw new SharedGitError('record-conflict', `candidate record is malformed: ${file}`, {
      file,
      sha,
    });
  }
  return record;
}

/**
 * Cooperative cancellation: the `AbortSignal` is honored around and during
 * git invocations. The underlying `runGit` child remains bounded by its own
 * 30s timeout, so a lost race never leaks an unbounded process.
 */
function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new SharedGitError('aborted', 'shared-git operation aborted before the git invocation');
  }
}

async function raceSignal<T>(
  p: Promise<T>,
  signal: AbortSignal | undefined,
  op: string,
): Promise<T> {
  if (!signal) return p;
  if (signal.aborted) {
    void p.catch(() => undefined);
    throw new SharedGitError('aborted', `shared-git operation aborted during ${op}`);
  }
  // Swallow a late failure of the losing branch so an abort during a git call
  // cannot surface as an unhandled rejection after the caller already got the
  // abort error.
  void p.catch(() => undefined);
  let onAbort: (() => void) | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, reject) => {
        onAbort = () =>
          reject(new SharedGitError('aborted', `shared-git operation aborted during ${op}`));
        signal.addEventListener('abort', onAbort, { once: true });
      }),
    ]);
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
  }
}

function firstLine(text: string): string {
  return (text.trim().split('\n')[0] ?? '').trim();
}

/**
 * Turn the working-tree content of `paths` into a dangling candidate commit
 * built on the latest origin tip of the target branch. Never touches the real
 * index or HEAD; the exact diff is available at `patchPath` for review.
 */
export async function prepareSharedCommit(
  input: PrepareSharedCommitInput,
): Promise<PreparedSharedCommit> {
  const cwdAbs = path.resolve(input.cwd);
  const paths = normalizePaths(cwdAbs, input.paths);
  if (typeof input.message !== 'string' || input.message.trim() === '') {
    throw invalid('message must be a non-empty string');
  }
  await assertWorkTree(cwdAbs);
  const branch = await resolveTargetBranch(cwdAbs, input.branch);
  const remoteUrl = await getOriginUrl(cwdAbs);
  const tip = await lsRemoteBranch(cwdAbs, remoteUrl, branch, input.signal);
  if (tip) {
    await fetchOriginBranch(cwdAbs, branch, input.signal);
    const base = await run(cwdAbs, ['merge-base', 'HEAD', tip], { signal: input.signal });
    const own = new Set(input.ownCommits ?? []);
    const drift = await scanDrift(cwdAbs, base.stdout.trim(), tip, paths, own, input.signal);
    if (drift.driftPaths.length) {
      throw new SharedGitError(
        'origin-advanced',
        'Origin changed a leased path since the shared checkout base. Ask the leader before combining those changes.',
        drift,
      );
    }
  }
  const { cacheRoot, candidatesDir } = await cacheDirs(input.cacheDir, cwdAbs);
  const tmpDir = await fs.mkdtemp(path.join(cacheRoot, 'tmp-'));
  try {
    const treeSha = await raceSignal(
      buildCandidateTree(cwdAbs, tip, paths, tmpDir),
      input.signal,
      'build-candidate-tree',
    );
    if (tip) {
      const baseTree = (
        await run(cwdAbs, ['rev-parse', `${tip}^{tree}`], { op: 'rev-parse', signal: input.signal })
      ).stdout.trim();
      if (treeSha === baseTree) {
        throw invalid(
          'the given paths carry no changes against latest origin — candidate would be empty',
        );
      }
    }
    const commitArgs = ['commit-tree', treeSha];
    if (tip) commitArgs.push('-p', tip);
    commitArgs.push('-m', input.message);
    const sha = (
      await run(cwdAbs, commitArgs, { op: 'commit-tree', signal: input.signal })
    ).stdout.trim();
    const patch = (
      await run(cwdAbs, ['diff-tree', '-p', '-r', '--root', '--no-commit-id', sha], {
        op: 'diff-tree',
        signal: input.signal,
      })
    ).stdout;
    const patchPath = path.join(candidatesDir, `${sha}.patch`);
    await writeFileOnce(patchPath, patch, 'candidate patch');
    await writeRecord(candidatesDir, {
      version: 1,
      sha,
      treeSha,
      baseSha: tip,
      branch,
      remoteUrl,
      paths,
      message: input.message,
      patchPath,
      ownCommits: [...(input.ownCommits ?? [])],
      createdAt: new Date().toISOString(),
    });
    return { sha, patchPath, baseSha: tip, branch, remoteUrl };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

/**
 * Per-path drift classification for a moved origin tip: commits in
 * `base..tip` touching the candidate paths, minus the agent's own commits.
 */
async function scanDrift(
  cwd: string,
  baseSha: string,
  tip: string | null,
  paths: readonly string[],
  own: ReadonlySet<string>,
  signal?: AbortSignal,
): Promise<{ foreignCommits: string[]; driftPaths: string[] }> {
  if (tip === null) return { foreignCommits: [], driftPaths: [] };
  const byPath = new Map<string, Set<string>>();
  for (const p of paths) {
    const { stdout } = await run(cwd, ['log', '--format=%H', `${baseSha}..${tip}`, '--', p], {
      op: 'log',
      signal,
    });
    for (const line of stdout.split('\n')) {
      const s = line.trim();
      if (/^[0-9a-f]{8,64}$/.test(s) && !own.has(s)) {
        if (!byPath.has(s)) byPath.set(s, new Set());
        byPath.get(s)?.add(p);
      }
    }
  }
  const foreignCommits = [...byPath.keys()].sort();
  const driftPaths = paths.filter((p) => [...byPath.values()].some((set) => set.has(p)));
  return { foreignCommits, driftPaths };
}

function driftMessage(
  baseSha: string | null,
  tip: string | null,
  foreign: { foreignCommits: string[]; driftPaths: string[] },
  branch: string,
): string {
  const where = `origin/${branch} is at ${tip ?? '(branch absent)'}, candidate base is ${baseSha ?? '(none)'}`;
  if (baseSha !== null && tip === null) {
    return `refusing to push: ${where} — the remote branch disappeared since the candidate was prepared; re-prepare against latest origin`;
  }
  if (foreign.driftPaths.length > 0) {
    const commits = foreign.foreignCommits.join(', ');
    return `refusing to push: ${where} — foreign commits touch candidate paths (${foreign.driftPaths.join(', ')}; commits: ${commits}); re-prepare against latest origin`;
  }
  return `refusing to push: ${where} — origin advanced outside the candidate paths; re-prepare against latest origin`;
}

/**
 * Push a prepared candidate to the exact remote URL recorded at prepare time
 * and prove the result there by containment. Refuses unless origin still
 * sits exactly on the candidate's base (guaranteed fast-forward), classifies
 * origin advances per path (excluding `ownCommits`), and enforces the
 * pre-push `origin/<branch>..HEAD` allowlist against `ownCommits`. Never
 * moves HEAD or the real index.
 */
export async function pushSharedCommit(input: PushSharedCommitInput): Promise<PushedSharedCommit> {
  const cwd = path.resolve(input.cwd);
  const sha = typeof input.sha === 'string' ? input.sha.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{8,64}$/.test(sha))
    throw invalid(`not a commit sha: ${JSON.stringify(input.sha)}`);
  await assertWorkTree(cwd);
  const { candidatesDir } = await cacheDirs(input.cacheDir, cwd);
  const record = await readRecord(candidatesDir, sha);
  const own = new Set<string>(
    [...(input.ownCommits ?? []), ...record.ownCommits].map((s) => s.trim().toLowerCase()),
  );
  const sig = input.signal;
  throwIfAborted(sig);
  const cat = await raceSignal(runGit(['cat-file', '-e', `${sha}^{commit}`], cwd), sig, 'cat-file');
  if (cat.code !== 0) {
    throw new SharedGitError(
      'missing-commit',
      `candidate ${sha} is not a commit object in ${cwd} (was it created in another clone?)`,
      { sha, stderr: cat.stderr.trim() },
    );
  }
  // Exact remote: `origin` must still resolve to the URL the candidate was
  // prepared against — pushes and proofs go nowhere else.
  const getUrl = await raceSignal(
    runGit(['remote', 'get-url', 'origin'], cwd),
    sig,
    'remote get-url',
  );
  const currentUrl = getUrl.stdout.trim();
  if (getUrl.code !== 0 || currentUrl !== record.remoteUrl) {
    throw new SharedGitError(
      'remote-changed',
      `refusing to push: "origin" now resolves to ${currentUrl || '(unset)'}, but candidate ${sha} was prepared against ${record.remoteUrl}`,
      { recordedUrl: record.remoteUrl, currentUrl },
    );
  }
  const branchRef = `refs/remotes/origin/${record.branch}`;
  const probe = await raceSignal(
    runGit(['rev-parse', '--verify', '--quiet', `${branchRef}^{commit}`], cwd),
    sig,
    'rev-parse',
  );
  if (record.baseSha !== null || probe.code === 0) {
    try {
      await fetchOriginBranch(cwd, record.branch, sig);
    } catch (err) {
      // A vanished remote branch is drift, not an infrastructure failure.
      if (record.baseSha !== null && err instanceof SharedGitError && err.code === 'git-failed') {
        const stillThere = await lsRemoteBranch(cwd, record.remoteUrl, record.branch, sig);
        if (stillThere === null) {
          throw new SharedGitError(
            'origin-advanced',
            driftMessage(
              record.baseSha,
              null,
              { foreignCommits: [], driftPaths: [] },
              record.branch,
            ),
            { remoteTip: null, baseSha: record.baseSha, foreignCommits: [], driftPaths: [] },
          );
        }
      }
      throw err;
    }
  }
  const tipRes = await raceSignal(
    runGit(['rev-parse', '--verify', '--quiet', `${branchRef}^{commit}`], cwd),
    sig,
    'rev-parse',
  );
  const tip = tipRes.code === 0 ? tipRes.stdout.trim() : null;
  // Pre-push allowlist (explicit user mandate): every commit in
  // `origin/<branch>..HEAD` must be one of the agent's own commits. The
  // temp-index candidate carries none of them, but a shared push must not
  // coexist with unowned local history on HEAD.
  if (tip !== null) {
    const head = await raceSignal(
      runGit(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], cwd),
      sig,
      'rev-parse',
    );
    if (head.code === 0) {
      const range = await raceSignal(
        runGit(['log', '--format=%H', `${branchRef}..HEAD`], cwd),
        sig,
        'log',
      );
      if (range.code !== 0) {
        throw new SharedGitError(
          'git-failed',
          `git log failed (exit ${range.code}): ${firstLine(range.stderr)}`,
          { op: 'log' },
        );
      }
      const foreign = range.stdout
        .split('\n')
        .map((s) => s.trim())
        .filter((s) => /^[0-9a-f]{8,64}$/.test(s) && !own.has(s));
      if (foreign.length > 0) {
        throw new SharedGitError(
          'foreign-head-commits',
          `refusing to push: origin/${record.branch}..HEAD contains ${foreign.length} commit(s) outside ownCommits (first: ${foreign[0]}) — commit them through the shared flow or pass them as ownCommits`,
          { foreignCommits: foreign, branch: record.branch },
        );
      }
    }
  }
  if (tip !== null) {
    const contains = await run(cwd, ['branch', '-r', '--contains', sha], { signal: sig });
    if (contains.stdout.split('\n').some((branch) => branch.trim() === `origin/${record.branch}`)) {
      return { sha, branch: record.branch, remoteUrl: record.remoteUrl, remoteTip: tip };
    }
  }
  // Drift: the remote must still sit exactly on the candidate base.
  if (tip !== record.baseSha) {
    const foreign = await scanDrift(cwd, record.baseSha ?? '', tip, record.paths, own, sig);
    throw new SharedGitError(
      'origin-advanced',
      driftMessage(record.baseSha, tip, foreign, record.branch),
      { remoteTip: tip, baseSha: record.baseSha, ...foreign },
    );
  }
  await run(cwd, ['push', record.remoteUrl, `${sha}:refs/heads/${record.branch}`], {
    op: 'push',
    signal: sig,
  });
  // Containment proof on the exact origin/<branch>: equality would break when
  // a concurrent writer advances the branch after our push — containment holds.
  await fetchOriginBranch(cwd, record.branch, sig);
  const contains = await raceSignal(
    runGit(['branch', '-r', '--contains', sha], cwd),
    sig,
    'branch -r --contains',
  );
  if (contains.code !== 0) {
    throw new SharedGitError(
      'remote-mismatch',
      `containment proof failed for ${sha}: ${firstLine(contains.stderr)}`,
      { sha, op: 'branch -r --contains' },
    );
  }
  const listed = contains.stdout.split('\n').map((l) => l.trim());
  if (!listed.includes(`origin/${record.branch}`)) {
    const now = await raceSignal(
      runGit(['rev-parse', '--verify', '--quiet', `${branchRef}^{commit}`], cwd),
      sig,
      'rev-parse',
    );
    throw new SharedGitError(
      'remote-mismatch',
      `push verification failed: origin/${record.branch} does not contain ${sha} (tip ${now.code === 0 ? now.stdout.trim() : '(absent)'})`,
      { sha, branch: record.branch, remoteTip: now.code === 0 ? now.stdout.trim() : null },
    );
  }
  const finalTip = (
    await run(cwd, ['rev-parse', branchRef], { op: 'rev-parse', signal: sig })
  ).stdout.trim();
  return { sha, branch: record.branch, remoteUrl: record.remoteUrl, remoteTip: finalTip };
}
