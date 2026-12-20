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
