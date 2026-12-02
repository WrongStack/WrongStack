export interface SessionMetadata {
  id: string;
  title?: string | undefined;
  model?: string | undefined;
  provider?: string | undefined;
  startedAt: string;
  /** Version of the tier and Scout provider projections selected at journal creation. */
  providerToolSchemaVersion?: number | undefined;
  /** Scout promotions sampled at session creation. */
  scoutLearnedTools?: readonly string[] | undefined;
  /** Provider tool projection pinned when the session was created. */
  quickToolSchemaVersion?: number | undefined;
  /** Journal pin for the direct shell in compact Quick and Scout. */
  quickShellTool?: 'bash' | 'pwsh' | undefined;
  endedAt?: string | undefined;
  /**
   * Tool calls the previous run had issued but not resolved when it closed,
   * as recorded on `session_end`.
   *
   * Diagnostic only. Resume does NOT restore pending state from this: it
   * derives the same fact from the replayed conversation
   * (the SessionData.pendingToolUseCount field), which also covers the crash
   * case where no `session_end` was ever written. Nothing re-executes these.
   */
  pendingToolUses?: string[] | undefined;
  /**
   * Absolute checkout directory the session runs in. Differs from the
   * project's identity root in a linked git worktree, whose sessions share
   * the main checkout's store (see `canonicalProjectRoot`).
   */
  checkout?: string | undefined;
  /** Parent journal metadata when this session was created by fork(). */
  forkedFrom?:
    | {
        sessionId: string;
        checkpointPromptIndex?: number | undefined;
        checkpointHash: string;
        workspace: 'shared-current';
        workspaceCheckpointHash?: string | undefined;
      }
    | undefined;
}

export type FileSnapshot = {
  path: string;
  action: 'created' | 'modified' | 'deleted';
  before: string | null;
  after: string | null;
};

export interface WorkspaceCheckpointRef {
  manifestHash: string;
  baseHead: string;
  entryCount: number;
  unresolvedCount: number;
  capturedAt: string;
  /** The base commit of the checkout plus every non-ignored changed/untracked path. */
  coverage: WorkspaceCheckpointCoverage;
}

/** Which version control the checkpoint's base commit belongs to. */
export type WorkspaceCheckpointCoverage =
  | 'git-head-plus-dirty'
  | 'jj-head-plus-dirty'
  | 'hg-head-plus-dirty';
