import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  buildReviewScopeManifest,
  CHIMERA_REVIEW_PROMPT,
  type ChimeraReviewCompletePayload,
  type ChimeraReviewNeededPayload,
  classifyChimeraReviewSource,
  classifyZeroTokenReviewFastPath,
  filterOperatorSuppressedFindings,
  integrateFindings,
  maybeCompactReviewStores,
  type ParsedReviewReport,
  parseChimeraReviewReport,
  persistReviewReport,
  type ReviewUsageMetrics,
  recordCompletedReview,
  renderChimeraReportMarkdown,
  verifyFindingsAgainstDisk,
} from '@wrongstack/builtin-plugins';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Config, SessionWriter } from '@wrongstack/contracts/types';
import type { Director as FleetDirector, RemoteMailbox } from '@wrongstack/coordination';
import {
  areSubagentsAllowedForSession,
  type ProviderModelStatusTracker,
} from '@wrongstack/coordination';
import type { Agent as CoreAgent } from '@wrongstack/core/agent';
import { effectiveFallbackChain, fallbackProfileChain } from '@wrongstack/core/agent';
import { toErrorMessage } from '@wrongstack/core/utils';
import { publishChimeraReport } from './chimera-notification.js';
import {
  buildChimeraReviewTaskDescription,
  isChimeraAllClearReview,
} from './chimera-review-task.js';
import {
  applyChimeraReviewerReadOnlyPolicy,
  assignReviewerModels,
  buildReviewerAttemptLadder,
  REVIEWER_LADDER_BUDGET_MS,
  resolveReviewerFallbackModels,
} from './chimera-reviewer-policy.js';
import { attemptLabel, runSubagentModelLadder } from './chimera-subagent-ladder.js';

type Director = Pick<FleetDirector, 'spawn' | 'assign' | 'awaitTasks' | 'terminate'>;
type Events = EventBus;
type Session = SessionWriter;
type Mailbox = Pick<RemoteMailbox, 'send' | 'ack'>;
type Agent = { ctx: Pick<CoreAgent['ctx'], 'activeRunSessionId' | 'session'> };

/**
 * Canonicalize a file path for citation gating. The reviewer can cite
 * absolute Windows paths (`D:\Codebox\...`) or mix casing on a
 * case-insensitive filesystem; without this normalization, every citation
 * counts as "out of scope" and the auto-fix eligibility guard silently
 * suppresses the fix while the mailbox directive still claims findings.
 *
 * Exported for unit testing — the citation-gating pipeline is otherwise
 * locked inside an event-handler closure and is not reachable from a
 * direct test.
 */
export function normalizeFileKeyForCitation(raw: string, cwd: string): string {
  const forward = raw.replace(/\\/g, '/').replace(/^\.\//, '');
  const isAbsolute = forward.startsWith('/') || /^[a-zA-Z]:\//.test(forward);
  // Use path.win32.relative when simulating win32 so Windows drive-letter
  // and backslash semantics are correct on POSIX hosts (CI runners).
  const pathMod = process.platform === 'win32' ? path.win32 : path;
  const relative = isAbsolute
    ? pathMod.relative(cwd, forward).replace(/\\/g, '/').replace(/^\.\//, '')
    : forward;
  return process.platform === 'win32' ? relative.toLowerCase() : relative;
}

/**
 * Operator-facing store-maintenance knobs, read live from `config` so a hot
 * config edit is picked up on the next review completion. Deliberately narrower
 * than core's `ReviewStoreMaintenanceOptions`: the CLI owns *reading config*,
 * core owns *interpreting it* (day→ms, `0` = disabled, garbage = default).
 */
type ChimeraStoreMaintenanceOptions = {
  /** Cap for non-terminal (`open`/`actioned`) review rows, in days. */
  openRetentionDays?: number | undefined;
  /** Cap for non-terminal (`active`/`triaged`/`in_progress`) findings, in days. */
  activeRetentionDays?: number | undefined;
};

/**
 * `config.extensions['wstack-chimera'].openRetentionDays` and
 * `...activeRetentionDays` — whole-day caps for the bounded-retention sweeps of
 * non-terminal review rows and non-terminal findings respectively.
 *
 * `extensions` is typed `Record<string, unknown>` at the source, so the value is
 * unvalidated user input: a string, `null`, a negative number or `NaN` must not
 * reach core as a usable cap. Anything that is not a finite non-negative number
 * is reported as unset, which leaves the decision to core's default rather than
 * silently picking a policy here.
 */
function readPositiveNumber(config: Config, key: string): number | undefined {
  const raw = (config.extensions as Record<string, Record<string, unknown>> | undefined)?.[
    'wstack-chimera'
  ]?.[key];
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
}

type InstallChimeraReviewHandlerOptions = {
  events: Events;
  director: Director | null | undefined;
  session: Session;
  mailbox: Mailbox;
  agent: Agent;
  config: Config;
  projectDir: string;
  /**
   * Shared provider/model status tracker. When supplied, the round-robin
   * Chimera reviewer spawn skips (provider, model) pairs currently in the
   * waiting room (`state: 'blocked'`) so a 429-stricken model is never
   * re-spawned on a concurrent reviewer turn. The tracker is the same
   * singleton the leader's `/provider-status` reads from; see
   * `packages/core/src/coordination/provider-status-tracker.ts`.
   */
  statusTracker?: ProviderModelStatusTracker | undefined;
  /**
   * Persistence seam, injectable for tests. The third argument carries the
   * operator's store-maintenance knobs resolved from `config` at call time, so
   * a hot config edit applies to the next completion. Test doubles may ignore it.
   */
  persistReview?:
    | ((
        payload: ChimeraReviewCompletePayload,
        projectDir: string,
        maintenance?: ChimeraStoreMaintenanceOptions,
      ) => Promise<void>)
    | undefined;
  trackWork: (work: Promise<void>) => void;
  /** Optional session-teardown chain — the wildcard listener disposer is
   *  pushed here so the registration is released when the session ends. */
  teardownHandlers?: Array<() => void> | undefined;
};

export function installChimeraReviewHandler({
  events,
  director,
  session,
  mailbox,
  agent,
  config,
  projectDir,
  statusTracker,
  persistReview = persistChimeraReview,
  trackWork,
  teardownHandlers,
}: InstallChimeraReviewHandlerOptions): void {
  // Capture the disposer instead of discarding it — the wildcard listener
  // otherwise accumulates in EventBus.wildcards until the process cap is
  // hit (see the EventBus leak board card). Owner tag included so a cap
  // rejection log names this registration site.
  const off = events.onPattern(
    'chimera.review_needed',
    (_event, payload) => {
      const p = payload as ChimeraReviewNeededPayload;
      const reviewSessionId = agent.ctx.activeRunSessionId ?? agent.ctx.session?.id ?? session.id;
      const releaseAbortedReview = async (reasonStatus: string): Promise<void> => {
        const abortedCompletion: ChimeraReviewCompletePayload = {
          bundle: p,
          reviewText: '',
          status: reasonStatus,
          cwd: p.cwd,
          sessionId: reviewSessionId,
        };
        try {
          await recordCompletedReview(events, abortedCompletion);
        } finally {
          events.emitCustom('chimera.review_complete', abortedCompletion);
        }
      };

      if (!areSubagentsAllowedForSession(reviewSessionId)) {
        void releaseAbortedReview('skipped').catch(() => undefined);
        return;
      }
      const dir = director;
      if (!dir) {
        // No Director — the review will never spawn. Release the claims made by
        // the emitter and notify `chimera.review_complete` so `inFlight` slots
        // and file content claims are never stranded.
        void releaseAbortedReview('skipped').catch(() => undefined);
        return;
      }
      if (p.files.length === 0) {
        void releaseAbortedReview('skipped').catch(() => undefined);
        return;
      }

      /**
       * Record a reviewer degradation/recovery step in the transcript. Matches the
       * `error`-typed notices this handler already uses for non-fatal fallbacks,
       * and never throws — a failed append must not abort the review itself.
       */
      const appendChimeraNotice = async (message: string): Promise<void> => {
        try {
          await session.append({
            type: 'error',
            ts: new Date().toISOString(),
            message,
            phase: 'agent',
          });
        } catch (err) {
          console.warn(
            JSON.stringify({
              level: 'warn',
              event: 'execution.chimera_notice_append_failed',
              message: toErrorMessage(err),
              timestamp: new Date().toISOString(),
            }),
          );
        }
      };

      /**
       * Persist before publishing completion so report/finding durability is
       * part of the same promise that shutdown already waits for. Completion
       * still reaches cascade and observability listeners when persistence
       * fails, but the failure is explicit in both the event stream and the
       * session transcript.
       */
      let completionDispatched = false;
      let persisted = false;
      const persistAndEmitCompletion = async (
        completion: ChimeraReviewCompletePayload,
      ): Promise<void> => {
        try {
          await persistReview(completion, projectDir, {
            // Read per completion, not once at install time, so an operator
            // editing either key takes effect without a restart.
            openRetentionDays: readPositiveNumber(config, 'openRetentionDays'),
            activeRetentionDays: readPositiveNumber(config, 'activeRetentionDays'),
          });
          persisted = true;
          events.emitCustom('chimera.review_persisted', {
            reportId: completion.reportId,
            sessionId: completion.sessionId,
            cwd: completion.cwd,
          });
        } catch (error) {
          const message = toErrorMessage(error);
          events.emitCustom('chimera.review_persistence_failed', {
            reportId: completion.reportId,
            sessionId: completion.sessionId,
            cwd: completion.cwd,
            error: message,
          });
          await appendChimeraNotice(`🦂 Chimera report persistence failed: ${message}.`);
        } finally {
          completionDispatched = true;
          // The optional post-session plugin previously owned this release.
          // Keep it in the always-installed execution owner so auto-review-only
          // sessions cannot retain content claims forever.
          await recordCompletedReview(events, completion).catch((error: unknown) =>
            appendChimeraNotice(`Chimera claim bookkeeping failed: ${toErrorMessage(error)}`),
          );
          events.emitCustom('chimera.review_complete', completion);
        }
      };

      trackWork(
        (async () => {
          let subagentId: string | undefined;
          try {
            const fastPath = classifyZeroTokenReviewFastPath(p);
            if (fastPath.eligible) {
              const scopeManifest = buildReviewScopeManifest(p);
              const usageMetrics: ReviewUsageMetrics = {
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0,
                costUsd: 0,
                iterations: 0,
                toolCalls: 0,
                durationMs: 0,
                attemptsUsed: 0,
              };
              const reportId = randomUUID();
              const reviewText = renderChimeraReportMarkdown({
                findings: [],
                fileCount: p.files.length,
                skippedCount: p.skippedFiles?.length,
                durationSeconds: 0,
                totalTokens: 0,
              });
              const verifiedParsedReport: ParsedReviewReport = {
                findings: [],
                unparseableCount: 0,
                durationSeconds: 0,
                structured: true,
              };
              if (p.config && p.config.model !== 'deterministic-prescreen') {
                p.config = { ...p.config, model: 'deterministic-prescreen' };
              }
              await persistAndEmitCompletion({
                bundle: p,
                reviewText,
                status: 'success',
                cwd: p.cwd,
                sessionId: reviewSessionId,
                reportId,
                parsedReport: verifiedParsedReport,
                usage: usageMetrics,
                scopeManifest,
              } satisfies ChimeraReviewCompletePayload);

              const reason =
                fastPath.reason === 'docs_only' ? 'docs-only' : 'comment/whitespace-only';
              await publishChimeraReport({
                events,
                mailbox,
                appendNotice: appendChimeraNotice,
                reportId,
                sessionId: reviewSessionId,
                fileCount: p.files.length,
                findingCount: 0,
                hasActionableFindings: false,
                persisted,
                allClear: true,
                reviewText,
                summary: `🦂 Chimera report ready — ${p.files.length} file(s) checked (${reason}, 0 tokens), no actionable findings.`,
                directive: `No actionable findings (0 tokens, deterministic pre-screen: ${reason}).`,
              });
              return;
            }

            const taskDesc = buildChimeraReviewTaskDescription(p);

            // Only mid-session auto-review supplies a rotation pool. Ordinary
            // reviews use the selected primary and ordered backups on every run.
            const baseFallbacks =
              p.reviewFallbackModels ??
              resolveReviewerFallbackModels([
                ...(p.config.fallbackModels ?? []),
                ...(p.config.fallbackProfile
                  ? fallbackProfileChain(config, p.config.fallbackProfile)
                  : []),
              ]);
            const assigned = assignReviewerModels(
              p.config.provider?.trim() || config.provider,
              p.config.model?.trim() || config.model,
              baseFallbacks,
              p.reviewFallbackModels ? (p.reviewModelSelection ?? 'round-robin') : 'ordered',
              statusTracker,
            );
            // A dead model must never cost us the review. The first rung is the
            // assignment we would have spawned anyway; the rest are only reached
            // when a rung fails, ending at the session model as the last resort.
            // The Chimera-specific fallbackProfile chain (if configured) is
            // already merged into assigned.fallbackModels above. The ladder's
            // profileChain is the session-level fallback, giving the reviewer a
            // broader pool as a last resort before the session model itself.
            const ladder = buildReviewerAttemptLadder({
              assigned,
              profileChain: effectiveFallbackChain(config),
              session: { provider: config.provider, model: config.model },
            });
            const ladderRefs = ladder.map(attemptLabel);

            const outcome = await runSubagentModelLadder({
              director: dir,
              ladder,
              budgetMs: REVIEWER_LADDER_BUDGET_MS,
              keepWinnerAlive: false,
              buildConfig: (attempt, timeoutMs) =>
                applyChimeraReviewerReadOnlyPolicy({
                  name: 'chimera-review',
                  originSessionId: reviewSessionId,
                  role: 'reviewer',
                  cwd: p.cwd,
                  systemPromptOverride: CHIMERA_REVIEW_PROMPT,
                  maxIterations: 12,
                  maxToolCalls: 25,
                  timeoutMs,
                  provider: attempt.provider,
                  model: attempt.model,
                  fallbackModels: attempt.fallbackModels,
                  // Reviewers are ephemeral background infrastructure: they must
                  // not consume the leader's lifetime maxSpawns budget.
                  spawnBudgetExempt: true,
                }),
              // The reviewer is read-only, so a retry re-runs the task verbatim.
              buildTask: () => taskDesc,
              onAttemptFailed: async (failure, next) => {
                console.warn(
                  JSON.stringify({
                    level: 'warn',
                    event: 'execution.chimera_reviewer_attempt_failed',
                    message: failure.reason,
                    model: failure.model,
                    tier: failure.tier,
                    attempt: failure.attempt,
                    of: ladder.length,
                    nextModel: next ? attemptLabel(next) : undefined,
                    timestamp: new Date().toISOString(),
                  }),
                );
                if (!next) return;
                events.emitCustom('chimera.reviewer_model_fallback', {
                  from: failure.model,
                  to: attemptLabel(next),
                  tier: next.tier,
                  attempt: failure.attempt,
                  of: ladder.length,
                  reason: failure.reason,
                });
                await appendChimeraNotice(
                  `🦂 Chimera review on ${failure.model} failed (${failure.reason}) — retrying the same review on ${attemptLabel(next)} (${next.tier}).`,
                );
              },
              onRecovered: async (attempt, failures) => {
                await appendChimeraNotice(
                  `🦂 Chimera review recovered on ${attemptLabel(attempt)} (${attempt.tier}) after ${failures.length} failed attempt(s).`,
                );
              },
            });

            subagentId = outcome.subagentId;
            const result = outcome.result;
            const scopeManifest = buildReviewScopeManifest(p);
            const usageMetrics: ReviewUsageMetrics | undefined =
              outcome.accumulatedUsage ||
              outcome.totalIterations !== undefined ||
              outcome.totalToolCalls !== undefined ||
              outcome.totalDurationMs !== undefined
                ? {
                    inputTokens: outcome.accumulatedUsage?.inputTokens ?? 0,
                    outputTokens: outcome.accumulatedUsage?.outputTokens ?? 0,
                    ...(outcome.accumulatedUsage?.cacheReadTokens
                      ? { cacheReadTokens: outcome.accumulatedUsage.cacheReadTokens }
                      : {}),
                    ...(outcome.accumulatedUsage?.cacheWriteTokens
                      ? { cacheWriteTokens: outcome.accumulatedUsage.cacheWriteTokens }
                      : {}),
                    totalTokens: outcome.accumulatedUsage?.totalTokens ?? 0,
                    costUsd: outcome.accumulatedUsage?.costUsd ?? 0,
                    ...(outcome.totalIterations !== undefined
                      ? { iterations: outcome.totalIterations }
                      : {}),
                    ...(outcome.totalToolCalls !== undefined
                      ? { toolCalls: outcome.totalToolCalls }
                      : {}),
                    ...(outcome.totalDurationMs !== undefined
                      ? { durationMs: outcome.totalDurationMs }
                      : {}),
                    attemptsUsed: outcome.attemptsUsed,
                  }
                : undefined;

            const reportId = randomUUID();
            const output = result?.result;
            const rawReviewText =
              typeof output === 'string'
                ? output.trim()
                : output == null
                  ? ''
                  : JSON.stringify(output);
            if (result?.status !== 'success' || !rawReviewText) {
              const empty = result?.status === 'success';
              const status = empty ? 'failed' : (result?.status ?? 'unknown');
              const detail = empty
                ? 'Reviewer returned an empty report'
                : outcome.lastError
                  ? toErrorMessage(outcome.lastError)
                  : `${status}: ${result?.error?.message ?? 'no result'}`;
              const failureReason = `${detail} — ${outcome.attemptsUsed} attempt(s): ${ladderRefs.slice(0, outcome.attemptsUsed).join(' → ')}`;
              await appendChimeraNotice(`🦂 Chimera review failed: ${failureReason}`);
              await persistAndEmitCompletion({
                bundle: p,
                reviewText: '',
                status,
                failureReason,
                cwd: p.cwd,
                sessionId: reviewSessionId,
                reportId,
                ...(usageMetrics ? { usage: usageMetrics } : {}),
                scopeManifest,
              });
              events.emitCustom('chimera.report_available', {
                reportId,
                sessionId: reviewSessionId,
                fileCount: p.files.length,
                findingCount: 0,
                hasActionableFindings: false,
                message: `🦂 Chimera review failed after ${outcome.attemptsUsed} attempt(s). ${persisted ? 'See Chimera Reviews for details.' : 'Report storage failed.'}`,
              });
              return;
            }

            // P0-1/P0-2: parse the report ONCE with full provenance context,
            // then verify every finding against the working tree before
            // anything is persisted. The verified report rides the completion
            // payload so the store integrations and the cascade gate never
            // re-parse with a divergent context and never act on unverified
            // claims.
            const reviewSource = classifyChimeraReviewSource(p);
            const winningAttempt = outcome.wonAt ? ladder[outcome.wonAt - 1] : undefined;

            const parsedReport: ParsedReviewReport = parseChimeraReviewReport(rawReviewText, {
              sessionId: reviewSessionId,
              agentId:
                p.fileProvenance?.find((entry) => entry.agentId)?.agentId ?? 'chimera-review',
              reviewerModel: winningAttempt ? attemptLabel(winningAttempt) : undefined,
              reviewType: reviewSource,
              reportId,
            });

            const diskVerifiedFindings = await verifyFindingsAgainstDisk(parsedReport.findings, {
              cwd: p.cwd,
            });
            const { findings: verifiedFindings, suppressedCount } =
              await filterOperatorSuppressedFindings(diskVerifiedFindings, projectDir);
            const computedDurationSeconds =
              parsedReport.durationSeconds ??
              (usageMetrics?.durationMs && usageMetrics.durationMs >= 1000
                ? Math.round(usageMetrics.durationMs / 1000)
                : undefined);
            const verifiedParsedReport: ParsedReviewReport = {
              ...parsedReport,
              ...(computedDurationSeconds !== undefined
                ? { durationSeconds: computedDurationSeconds }
                : {}),
              findings: verifiedFindings,
            };

            // JSON-only output contract: when the reviewer emitted structured JSON
            // without Markdown report headings (or when every emitted finding was
            // stripped by the operator-suppression gate), deterministically synthesize
            // the canonical `## 🦂 Chimera Review` Markdown report so every downstream
            // UI, CLI command, and mailbox reader receives clean human Markdown.
            // If a legacy/hybrid model emitted Markdown + trailing fenced JSON,
            // strip the trailing JSON fence so raw JSON never clutters report views.
            const hasMarkdownHeading = /^#{2,3}\s+/m.test(rawReviewText);
            const allFindingsSuppressed = suppressedCount > 0 && verifiedFindings.length === 0;
            const reviewText =
              (parsedReport.structured && !hasMarkdownHeading) || allFindingsSuppressed
                ? renderChimeraReportMarkdown({
                    findings: verifiedFindings,
                    fileCount: p.files.length,
                    skippedCount: p.skippedFiles?.length,
                    durationSeconds: computedDurationSeconds,
                    totalTokens: usageMetrics?.totalTokens,
                  })
                : parsedReport.structured && hasMarkdownHeading
                  ? rawReviewText
                      .replace(/\n*```json[ \t]*\r?\n[\s\S]*?\r?\n[ \t]*```\s*$/i, '')
                      .trim()
                  : rawReviewText;

            // Keep bundle identity (`p`) on `completion.bundle` when unchanged so
            // `recordCompletedReview` matches `startedReviews.get(bundle)`!
            // Stamp winning model in-place if needed without replacing the object ref.
            if (winningAttempt && winningAttempt.tier !== 'inherit') {
              p.config = {
                ...p.config,
                provider: winningAttempt.provider,
                model: winningAttempt.model,
              };
            }

            await persistAndEmitCompletion({
              bundle: p,
              reviewText,
              status: 'success',
              cwd: p.cwd,
              sessionId: reviewSessionId,
              reportId,
              parsedReport: verifiedParsedReport,
              ...(usageMetrics ? { usage: usageMetrics } : {}),
              scopeManifest,
            } satisfies ChimeraReviewCompletePayload);

            if (reviewText) {
              const allClear =
                verifiedFindings.length === 0 &&
                parsedReport.unparseableCount === 0 &&
                isChimeraAllClearReview(reviewText);
              const citedFindings = verifiedFindings.filter((finding) => finding.location);
              // Normalize the changed-file set so reviewer citations can match
              // against absolute paths and case-variant spellings. The reviewer
              // may cite absolute Windows paths or mix casing; without this,
              // every citation counts as "dropped" and the passive report
              // notice would overstate the number of in-scope findings.
              const citedPaths = new Set(
                p.files.map((file) => normalizeFileKeyForCitation(file.path, p.cwd)),
              );
              // A shortened path must resolve uniquely. Never discard an explicit
              // directory prefix to make a different file with the same name match.
              const inScopeCited = citedFindings.filter((finding) => {
                if (!finding.location) return false;
                const key = normalizeFileKeyForCitation(finding.location.file, p.cwd);
                return (
                  citedPaths.has(key) ||
                  [...citedPaths].filter((cp) => cp.endsWith(`/${key}`)).length === 1
                );
              });
              const droppedCount = citedFindings.length - inScopeCited.length;
              const actionableFindings = inScopeCited.filter(
                (finding) => finding.verification?.status === 'verified',
              );
              const unverifiedInScope = inScopeCited.filter(
                (finding) => finding.verification?.status === 'unverified',
              );
              const failedVerificationCount = inScopeCited.filter(
                (finding) => finding.verification?.status === 'failed',
              ).length;
              const findingCount = actionableFindings.length + unverifiedInScope.length;
              const potential = findingCount > 0;
              const cascadeEnabled = p.cascadeOn && p.cascadeOn !== 'off';
              const followup = cascadeEnabled
                ? 'Leader follow-up is manual. Correction workers follow the separate cascade policy.'
                : 'No follow-up started; ask the leader to act if needed.';
              const detail = potential
                ? `${findingCount} potential finding(s) (${actionableFindings.length} verified, ${unverifiedInScope.length} unverified, ${failedVerificationCount} failed verification)`
                : allClear
                  ? 'no actionable findings'
                  : 'inconclusive report — inspect findings and citations';
              const summary = `🦂 Chimera report ready — ${p.files.length} file(s) checked, ${detail}. ${followup}`;
              const directive =
                potential && !cascadeEnabled
                  ? 'Chimera found potential issues. This report is informational: no leader turn, fix agent, or cascade was started.'
                  : summary;
              const warning = droppedCount
                ? ` ${droppedCount} citation(s) outside the changed-file set or ambiguous.`
                : '';
              await publishChimeraReport({
                events,
                mailbox,
                appendNotice: appendChimeraNotice,
                reportId,
                sessionId: reviewSessionId,
                fileCount: p.files.length,
                findingCount,
                hasActionableFindings: potential,
                allClear,
                reviewText,
                summary,
                persisted,
                directive: directive + warning,
              });
            }
          } catch (err) {
            if (!completionDispatched) {
              await releaseAbortedReview('error').catch(() => undefined);
            }
            try {
              await session.append({
                type: 'error',
                ts: new Date().toISOString(),
                message: `🦂 Chimera review failed: ${toErrorMessage(err)}`,
                phase: 'agent',
              });
            } catch (appendErr) {
              console.error(
                JSON.stringify({
                  level: 'error',
                  event: 'execution.chimera_review_append_failed',
                  message: toErrorMessage(appendErr),
                  timestamp: new Date().toISOString(),
                }),
              );
            }
          } finally {
            if (subagentId) {
              try {
                await dir.terminate(subagentId);
              } catch {
                /* best-effort — subagent may already be gone */
              }
            }
          }
        })(),
      );
    },
    'chimera-review',
  );
  // Session-scoped release: the caller's teardown chain (execution.ts
  // finally block) invokes this to drop the wildcard listener at session
  // end instead of letting it accumulate toward MAX_WILDCARDS.
  if (off) teardownHandlers?.push(off);
}

async function persistChimeraReview(
  payload: ChimeraReviewCompletePayload,
  projectDir: string,
  maintenance: ChimeraStoreMaintenanceOptions = {},
): Promise<void> {
  const reportId = payload.reportId;
  if (!reportId) throw new Error('Chimera completion is missing reportId');

  // Parent first: a crash between the two writes leaves a recoverable report,
  // never orphan findings that point at a missing report.
  await persistReviewReport(payload, reportId, projectDir);
  await integrateFindings(payload, projectDir, reportId);

  try {
    await maybeCompactReviewStores(projectDir, maintenance);
  } catch (error) {
    console.error(
      JSON.stringify({
        level: 'warn',
        event: 'execution.chimera_store_maintenance_failed',
        message: toErrorMessage(error),
        timestamp: new Date().toISOString(),
      }),
    );
  }
}
