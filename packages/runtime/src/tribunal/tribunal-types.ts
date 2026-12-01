/**
 * Result types of a Tribunal run, shared by the runner and the report
 * renderer without an import cycle between them.
 */
import type {
  ChimeraFinding,
  TribunalCandidate,
  TribunalSnapshot,
  TribunalVerdictKind,
} from '@wrongstack/builtin-plugins';

export type TribunalStage = 'context' | 'snapshot' | 'review' | 'verify' | 'persist';

export interface TribunalVerdictCounts {
  confirmed: number;
  plausible: number;
  refuted: number;
  unjudged: number;
}

/** A reviewer claim with the verifier's verdict, when one was given. */
export type TribunalClaim = TribunalCandidate & { verdict?: TribunalVerdictKind | undefined };

export interface TribunalRunResult {
  /**
   * `unverified`: the reviewer filed claims but no verifier judged any of them.
   * That is neither clean nor confirmed, and is never reported as either.
   */
  status: 'success' | 'unverified' | 'failed' | 'empty' | 'aborted';
  reportId: string;
  targetLabel: string;
  filesReviewed: number;
  filesSkipped: number;
  /** Reviewed paths and their change kind, for the stored report. */
  files: Array<{ path: string; status: 'added' | 'modified' }>;
  candidates: number;
  rejectedCandidates: number;
  verdicts: TribunalVerdictCounts;
  /** Claims no verifier judged (a verifier batch died or ran out of time). */
  unjudged: TribunalCandidate[];
  /** Every claim the reviewer filed, with the verifier's verdict when it gave one. */
  claims: TribunalClaim[];
  /** Findings that survived verification and the anchor check, best first. */
  findings: ChimeraFinding[];
  /** Findings dropped because the cited file/line does not exist at the head. */
  anchorFailures: number;
  reviewerModel?: string | undefined;
  verifierModel?: string | undefined;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  failureReason?: string | undefined;
  /** Partial-run problems that did not fail the review (a verifier batch died). */
  warnings: string[];
  snapshot?: Pick<TribunalSnapshot, 'root' | 'kind' | 'scope'> | undefined;
  /** Markdown summary for a terminal or chat surface. */
  markdown: string;
}
