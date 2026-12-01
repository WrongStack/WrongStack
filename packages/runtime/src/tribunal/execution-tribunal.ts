import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import {
  buildTribunalContext,
  buildTribunalReviewerTask,
  buildTribunalVerifierTask,
  type ChimeraFinding,
  createTribunalGit,
  filterOperatorSuppressedFindings,
  JsonlFindingStore,
  JsonlReportStore,
  type JudgedCandidate,
  materializeHeadSnapshot,
  parseTribunalCandidates,
  parseTribunalVerdicts,
  resolveTribunalTarget,
  type TribunalCandidate,
  type TribunalContext,
  type TribunalSnapshot,
  type TribunalTargetSpec,
  type TribunalVerdict,
  type TribunalVerdictKind,
  toTribunalFindings,
  verifyFindingsAgainstDisk,
} from '@wrongstack/builtin-plugins';
import type { Config, SubagentConfig, TaskResult } from '@wrongstack/contracts/types';
import type { Director as FleetDirector } from '@wrongstack/coordination';
import { readBundledInstructionText, toErrorMessage } from '@wrongstack/core/utils';
import {
  applyChimeraReviewerReadOnlyPolicy,
  REVIEWER_MIN_ATTEMPT_MS,
  type ReviewerAttempt,
} from '../chimera/chimera-reviewer-policy.js';
import { attemptLabel, runSubagentModelLadder } from '../chimera/chimera-subagent-ladder.js';
import {
  type ResolvedTribunalConfig,
  resolveTribunalConfig,
  tribunalReviewerLadder,
  tribunalVerifierLadder,
} from './tribunal-config.js';
import { renderTribunalReport } from './tribunal-report.js';

type Director = Pick<FleetDirector, 'spawn' | 'assign' | 'awaitTasks' | 'terminate'>;

export const TRIBUNAL_REVIEWER_NAME = 'tribunal-reviewer';
export const TRIBUNAL_VERIFIER_NAME = 'tribunal-verifier';
const VERIFIER_BATCH = 8;
/** Time held back from the reviewer so the verifier can always start. */
const VERIFIER_RESERVE_MS = 5 * 60_000;
/** On-demand and awaited by the caller, so bounded tighter than background Chimera. */
const DEFAULT_BUDGET_MS = 20 * 60_000;

export type TribunalStage = 'context' | 'snapshot' | 'review' | 'verify' | 'persist';

export interface TribunalRunInput {
  director: Director;
  config: Config;
  /** A directory inside the repository; the review runs at its top level. */
  cwd: string;
  /** Per-project data dir (`~/.wrongstack/projects/<slug>`): snapshots and stores. */
  projectDir: string;
  sessionId: string;
  spec: TribunalTargetSpec;
  /** Session goal or PR text, shown to the reviewer as the change's intent. */
  intent?: string | undefined;
  /** Write the report and findings to the project stores (default true). */
  persist?: boolean | undefined;
  /** Overrides `extensions.tribunal.showPlausible` / `maxFindings` for this run. */
  showPlausible?: boolean | undefined;
  maxFindings?: number | undefined;
  signal?: AbortSignal | undefined;
  budgetMs?: number | undefined;
  onStage?: ((stage: TribunalStage, detail: string) => void) | undefined;
}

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

class TribunalAborted extends Error {}

function judgeConfig(
  name: string,
  prompt: string,
  cwd: string,
  attempt: ReviewerAttempt,
  timeoutMs: number,
): SubagentConfig {
  return {
    ...applyChimeraReviewerReadOnlyPolicy({
      name,
      role: 'reviewer',
      cwd,
      systemPromptOverride: prompt,
      maxIterations: 40,
      maxToolCalls: 80,
      timeoutMs,
      provider: attempt.provider,
      model: attempt.model,
      fallbackModels: attempt.fallbackModels,
      spawnBudgetExempt: true,
    }),
    // The head snapshot is not covered by the code index: plain file tools only.
    tools: ['read', 'grep', 'glob'],
  };
}

function resultText(result: TaskResult | undefined): string {
  if (!result) return '';
  return typeof result.result === 'string' ? result.result : JSON.stringify(result.result ?? '');
}

interface Usage {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

function addUsage(total: Usage, outcome: { accumulatedUsage?: Partial<Usage> | undefined }): void {
  total.inputTokens += outcome.accumulatedUsage?.inputTokens ?? 0;
  total.outputTokens += outcome.accumulatedUsage?.outputTokens ?? 0;
  total.costUsd += outcome.accumulatedUsage?.costUsd ?? 0;
}

/**
 * Runs one Tribunal review: deterministic context → head snapshot → reviewer
 * → independent verifier → anchor check → store. Awaited by the caller; never
 * emits Chimera events, so auto-review's cascade cannot act on its findings.
 */
export async function runTribunalReview(input: TribunalRunInput): Promise<TribunalRunResult> {
  const startedAt = Date.now();
  const deadline = startedAt + (input.budgetMs ?? DEFAULT_BUDGET_MS);
  const tribunal: ResolvedTribunalConfig = resolveTribunalConfig(input.config);
  const showPlausible = input.showPlausible ?? tribunal.showPlausible;
  const maxFindings = input.maxFindings ?? tribunal.maxFindings;
  const reportId = randomUUID();
  const usage: Usage = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const warnings: string[] = [];
  const verdicts: TribunalVerdictCounts = { confirmed: 0, plausible: 0, refuted: 0, unjudged: 0 };
  let context: TribunalContext | undefined;
  let snapshot: TribunalSnapshot | undefined;
  let candidates: TribunalCandidate[] = [];
  let rejectedCandidates = 0;
  let reviewerModel: string | undefined;
  let verifierModel: string | undefined;
  let findings: ChimeraFinding[] = [];
  let anchorFailures = 0;
  const unjudged: TribunalCandidate[] = [];
  let claims: TribunalClaim[] = [];

  const checkpoint = (): void => {
    if (input.signal?.aborted) throw new TribunalAborted('cancelled');
    if (Date.now() > deadline) throw new Error('Tribunal time budget exhausted');
  };
  const remainingMs = (): number => Math.max(0, deadline - Date.now());
  // The reviewer must not starve the verifier: a ladder refuses to start a rung
  // with less than its minimum attempt time, which would leave every claim unjudged.
  const reviewerBudgetMs = (): number =>
    Math.max(REVIEWER_MIN_ATTEMPT_MS, remainingMs() - VERIFIER_RESERVE_MS);

  const finish = async (
    status: TribunalRunResult['status'],
    failureReason?: string,
  ): Promise<TribunalRunResult> => {
    const visible = findings
      .filter((f) => showPlausible || f.evidence?.tier !== 'plausible')
      .slice(0, maxFindings);
    const result: TribunalRunResult = {
      status,
      reportId,
      targetLabel: context?.target.label ?? describeSpec(input.spec),
      filesReviewed: context?.changeset.files.length ?? 0,
      filesSkipped: context?.changeset.skipped.length ?? 0,
      files: (context?.changeset.files ?? []).map((f) => ({
        path: f.path,
        status: f.status === 'added' ? ('added' as const) : ('modified' as const),
      })),
      candidates: candidates.length,
      rejectedCandidates,
      verdicts,
      unjudged,
      claims: claims.length > 0 ? claims : candidates,
      findings,
      anchorFailures,
      ...(reviewerModel ? { reviewerModel } : {}),
      ...(verifierModel ? { verifierModel } : {}),
      ...usage,
      durationMs: Date.now() - startedAt,
      ...(failureReason ? { failureReason } : {}),
      warnings,
      ...(snapshot
        ? { snapshot: { root: snapshot.root, kind: snapshot.kind, scope: snapshot.scope } }
        : {}),
      markdown: '',
    };
    result.markdown = renderTribunalReport(result, visible, { showPlausible });
    if (input.persist !== false && status !== 'empty' && status !== 'aborted') {
      input.onStage?.('persist', 'saving report and findings');
      await persistTribunalRun(input, result).catch((err: unknown) => {
        warnings.push(`persistence failed: ${toErrorMessage(err)}`);
      });
    }
    return result;
  };

  try {
    input.onStage?.('context', 'resolving changeset');
    const repoRoot = await repositoryRoot(input.cwd);
    const git = createTribunalGit(repoRoot);
    const target = await resolveTribunalTarget(git, input.spec);
    context = await buildTribunalContext(git, target, {
      cwd: repoRoot,
      maxFiles: tribunal.maxFiles,
      intent: input.intent,
    });
    if (context.changeset.files.length === 0) return await finish('empty');
    checkpoint();

    input.onStage?.(
      'snapshot',
      target.head.kind === 'worktree' ? 'working tree' : 'exporting head',
    );
    snapshot = await materializeHeadSnapshot(git, target, {
      repoRoot,
      snapshotsDir: path.join(input.projectDir, 'tribunal', 'snapshots'),
      scopePaths: [
        ...context.changeset.files.map((f) => f.path),
        ...context.blastRadius.usages.flatMap((u) => u.references.map((r) => r.file)),
      ],
    });
    const workspace = snapshot.kind;
    checkpoint();

    // ── Reviewer ────────────────────────────────────────────────────────
    const reviewerPrompt = readBundledInstructionText('llm/tribunal-reviewer.md');
    const reviewerTask = buildTribunalReviewerTask(context, workspace);
    const reviewLadder = tribunalReviewerLadder(input.config, tribunal);
    input.onStage?.(
      'review',
      `${context.changeset.files.length} file(s) on ${attemptLabel(reviewLadder[0]!)}`,
    );
    const review = await runSubagentModelLadder({
      director: input.director,
      ladder: reviewLadder,
      budgetMs: reviewerBudgetMs(),
      buildConfig: (attempt, timeoutMs) =>
        judgeConfig(TRIBUNAL_REVIEWER_NAME, reviewerPrompt, snapshot!.root, attempt, timeoutMs),
      buildTask: () => reviewerTask,
    });
    addUsage(usage, review);
    const reviewerAttempt = review.wonAt ? reviewLadder[review.wonAt - 1] : undefined;
    if (review.result?.status !== 'success' || !reviewerAttempt) {
      const detail = review.lastError
        ? toErrorMessage(review.lastError)
        : review.failures.map((f) => `${f.model}: ${f.reason}`).join('; ') || 'no result';
      return await finish('failed', `reviewer failed on every model — ${detail}`);
    }
    reviewerModel = attemptLabel(reviewerAttempt);
    const parsed = parseTribunalCandidates(resultText(review.result));
    if (!parsed.structured) {
      return await finish(
        'failed',
        `reviewer (${reviewerModel}) replied without a candidates JSON object`,
      );
    }
    candidates = parsed.candidates;
    rejectedCandidates = parsed.rejected.length;
    if (candidates.length === 0) return await finish('success');
    checkpoint();

    // ── Verifier ────────────────────────────────────────────────────────
    const verifierPrompt = readBundledInstructionText('llm/tribunal-verifier.md');
    const verifyLadder = tribunalVerifierLadder(input.config, tribunal, reviewerAttempt.provider);
    const judged: JudgedCandidate[] = [];
    for (let i = 0; i < candidates.length; i += VERIFIER_BATCH) {
      if (input.signal?.aborted) throw new TribunalAborted('cancelled');
      const batch = candidates.slice(i, i + VERIFIER_BATCH);
      if (remainingMs() < REVIEWER_MIN_ATTEMPT_MS) {
        // Out of time: the rest stay unjudged and are reported as such, never dropped.
        warnings.push(
          `time budget ran out before claims ${i + 1}–${candidates.length} were judged`,
        );
        for (const candidate of candidates.slice(i)) {
          verdicts.unjudged++;
          judged.push({ candidate });
        }
        break;
      }
      input.onStage?.(
        'verify',
        `claims ${i + 1}–${i + batch.length} of ${candidates.length} on ${attemptLabel(verifyLadder[0]!)}`,
      );
      const task = buildTribunalVerifierTask(context, batch, workspace);
      const outcome = await runSubagentModelLadder({
        director: input.director,
        ladder: verifyLadder,
        budgetMs: remainingMs(),
        buildConfig: (attempt, timeoutMs) =>
          judgeConfig(TRIBUNAL_VERIFIER_NAME, verifierPrompt, snapshot!.root, attempt, timeoutMs),
        buildTask: () => task,
      });
      addUsage(usage, outcome);
      const won = outcome.wonAt ? verifyLadder[outcome.wonAt - 1] : undefined;
      let batchVerdicts = new Map<string, TribunalVerdict>();
      if (outcome.result?.status === 'success' && won) {
        verifierModel ??= attemptLabel(won);
        const parsedVerdicts = parseTribunalVerdicts(
          resultText(outcome.result),
          new Set(batch.map((c) => c.id)),
        );
        if (!parsedVerdicts.structured) {
          warnings.push(`verifier (${attemptLabel(won)}) replied without a verdicts JSON object`);
        }
        batchVerdicts = parsedVerdicts.verdicts;
      } else {
        warnings.push(
          `verifier failed for claims ${i + 1}–${i + batch.length}: ${
            outcome.lastError ? toErrorMessage(outcome.lastError) : 'every model failed'
          }`,
        );
      }
      for (const candidate of batch) {
        const verdict = batchVerdicts.get(candidate.id);
        verdicts[verdict?.verdict ?? 'unjudged']++;
        judged.push({ candidate, ...(verdict ? { verdict } : {}) });
      }
    }

    for (const { candidate, verdict } of judged) if (!verdict) unjudged.push(candidate);
    claims = judged.map(({ candidate, verdict }) => ({
      ...candidate,
      ...(verdict ? { verdict: verdict.verdict } : {}),
    }));
    if (unjudged.length === candidates.length) {
      return await finish(
        'unverified',
        `no verifier judged the ${candidates.length} claim(s): ${warnings.join('; ') || 'no verdicts returned'}`,
      );
    }

    // ── Anchor check + operator suppressions ───────────────────────────
    const origin = {
      reportId,
      sessionId: input.sessionId,
      agentId: 'tribunal',
      reviewerModel,
    };
    const anchored = await verifyFindingsAgainstDisk(
      toTribunalFindings(judged, origin, { verifierModel }),
      { cwd: snapshot.root },
    );
    const present = anchored.filter((f) => f.verification?.status !== 'failed');
    anchorFailures = anchored.length - present.length;
    findings = (await filterOperatorSuppressedFindings(present, input.projectDir)).findings;
    return await finish('success');
  } catch (err) {
    if (err instanceof TribunalAborted) return finish('aborted', 'cancelled');
    return finish('failed', toErrorMessage(err));
  }
}

function describeSpec(spec: TribunalTargetSpec): string {
  switch (spec.kind) {
    case 'session':
      return 'session changes';
    case 'staged':
      return 'staged changes';
    case 'commit':
      return `commit ${spec.rev}`;
    case 'range':
      return `${spec.base}${spec.mergeBase ? '...' : '..'}${spec.head}`;
    case 'branch':
      return `branch vs ${spec.base}`;
  }
}

async function repositoryRoot(cwd: string): Promise<string> {
  const result = await createTribunalGit(cwd)(['rev-parse', '--show-toplevel']);
  if (result.code !== 0) throw new Error(`not a git repository: ${cwd}`);
  return path.resolve(result.stdout.trim());
}

const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const;

async function persistTribunalRun(
  input: TribunalRunInput,
  result: TribunalRunResult,
): Promise<void> {
  const counts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const f of result.findings) if (SEVERITIES.includes(f.severity)) counts[f.severity]++;
  await new JsonlReportStore(input.projectDir).persist({
    id: result.reportId,
    sessionId: input.sessionId,
    agentId: 'tribunal',
    reviewerModel: result.reviewerModel ?? 'unknown',
    source: 'tribunal',
    reviewStatus: result.status === 'success' ? 'success' : 'failed',
    files: result.files,
    counts,
    totalFindings: result.findings.length,
    unparseableCount: result.rejectedCandidates,
    durationSeconds: Math.max(1, Math.round(result.durationMs / 1000)),
    rawText: result.markdown,
    ...(result.failureReason ? { failureReason: result.failureReason } : {}),
    usage: {
      inputTokens: result.inputTokens,
      outputTokens: result.outputTokens,
      totalTokens: result.inputTokens + result.outputTokens,
      costUsd: result.costUsd,
      durationMs: result.durationMs,
    },
  });
  if (result.findings.length > 0) {
    await new JsonlFindingStore(input.projectDir).upsert(result.findings, {
      sessionId: input.sessionId,
      reportId: result.reportId,
      agentId: 'tribunal',
      model: result.reviewerModel ?? 'unknown',
    });
  }
}
