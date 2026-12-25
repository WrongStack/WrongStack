/** Git-worktree isolation contracts. Implementation: `worktree/`. */

/**
 * Lifecycle of a single worktree handle.
 *
 *   allocating → active → committing → merging → merged
 *                                            └─→ needs-review (conflict, kept)
 *   (any)      → failed
 */
export type WorktreeStatus =
  | 'allocating'
  | 'active'
  | 'committing'
  | 'merging'
  | 'merged'
  | 'needs-review'
  | 'failed';

export interface WorktreeHandle {
  /** Stable id (== slug). Used as the event `handleId`. */
  id: string;
  /** Caller-supplied owner (a phase id in Goal). */
  ownerId: string;
  /** Human label for the owner (phase name). */
  ownerLabel: string;
  slug: string;
  /** Absolute path to the worktree checkout. */
  dir: string;
  /** Branch checked out in the worktree (`wstack/ap/<slug>`). */
  branch: string;
  /** Branch the worktree was forked from and merges back into. */
  baseBranch: string;
  status: WorktreeStatus;
  createdAt: number;
  updatedAt: number;
  /** Diff stats from the last commit. */
  insertions: number;
  deletions: number;
  files: number;
  sha?: string | undefined;
  lastError?: string | undefined;
  conflictFiles?: string[] | undefined;
}

export interface AllocateOpts {
  /** Friendly basis for the slug/branch (e.g. the phase name). */
  slugHint?: string | undefined;
  ownerLabel?: string | undefined;
  /** Override the detected base branch. */
  baseBranch?: string | undefined;
}

export interface MergeOpts {
  squash?: boolean | undefined;
  message?: string | undefined;
  /**
   * Resolve markers in the temporary candidate checkout, never in the destination.
   * Return true to stage the resolved files. Failure parks the work for review.
   */
  resolve?: (info: { conflictFiles: string[]; cwd: string }) => Promise<boolean>;
  /** Check the committed, detached candidate before publication. A failed or thrown check blocks it. */
  verify?: (info: {
    cwd: string;
    resolved: boolean;
    /** Destination commit the candidate is built on. */
    base: string;
    /** The candidate has exactly the files of `verifiedTree`. */
    unchanged: boolean;
  }) => Promise<{ ok: boolean; reason?: string }>;
  /** The files the caller checked already, as `snapshotTree` named them. */
  verifiedTree?: string | undefined;
  /**
   * Check the candidate in the worktree itself, where the worker installed the
   * dependencies; the temporary checkout has none. What the check leaves behind
   * there is discarded. Only for a worktree that nobody else uses.
   */
  verifyInWorktree?: boolean | undefined;
  /**
   * Build and check the candidate again, at most this often, when only the
   * destination moved meanwhile. Default 0: report it and let the caller decide.
   */
  retryMovedBase?: number | undefined;
}

export interface MergeResult {
  ok: boolean;
  /** Commit this operation published, null for a verified no-op. Absent on legacy hosts. */
  publishedSha?: string | null;
  conflict?: boolean | undefined;
  conflictFiles?: string[] | undefined;
  stderr?: string | undefined;
  /** Nothing was wrong with the work: the destination moved while it was checked. */
  baseMoved?: boolean | undefined;
  /** True when an initial conflict was successfully resolved by `opts.resolve`. */
  resolved?: boolean | undefined;
}

/**
 * Worktree lifecycle surface behind `TOKENS.WorktreeManager` (per-phase
 * isolation in Goal). Implementation: `worktree/worktree-manager.ts`.
 */
export interface WorktreeManagerPort {
  allocate(ownerId: string, opts?: AllocateOpts): Promise<WorktreeHandle>;
  adopt(
    ownerId: string,
    saved: { dir: string; branch: string; baseBranch: string; ownerLabel?: string | undefined },
  ): Promise<WorktreeHandle>;
  commitAll(
    handle: WorktreeHandle,
    message: string,
  ): Promise<{ committed: boolean; error?: string | undefined }>;
  merge(handle: WorktreeHandle, opts?: MergeOpts): Promise<MergeResult>;
  release(handle: WorktreeHandle, opts?: { keep?: boolean | undefined }): Promise<void>;
  get(ownerId: string): WorktreeHandle | undefined;
  list(): WorktreeHandle[];
}
