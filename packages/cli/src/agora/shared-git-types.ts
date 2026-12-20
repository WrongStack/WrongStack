/** Input for {@link prepareSharedCommit}. */
export interface PrepareSharedCommitInput {
  source?: { root: string; tree: string };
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
