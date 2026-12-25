/**
 * Phase start/finish gates for PhaseOrchestrator: isolated worktree
 * acquisition and the verify→repair loop. Split out of phase-orchestrator.ts.
 */
import { toErrorMessage } from '@wrongstack/core/utils';
import {
  failPhaseAfterTasks,
  type IntegrationContext,
  worktreeEnv,
} from './phase-orchestrator-integration.js';
import { keepTail } from './phase-orchestrator-queries.js';
import type { PhaseNode } from './types.js';

/**
 * Allocate (or re-adopt after a resume) an isolated git worktree for a phase
 * when a manager is wired. A persisted isolated run must never silently switch
 * to the base tree: when that would happen the phase is failed and this
 * returns false. A fresh allocation failure may fall back to the shared tree.
 */
export async function acquirePhaseWorktree(
  int: IntegrationContext,
  phase: PhaseNode,
): Promise<boolean> {
  if (!int.worktrees || int.phaseWorktrees.has(phase.id)) return true;
  const savedWorktree = phase.metadata?.['worktreeResume'] as
    | { dir?: unknown; branch?: unknown; baseBranch?: unknown }
    | undefined;
  const canAdopt = savedWorktree && phase.metadata?.['integrationStatus'] !== 'merged';
  try {
    const handle = canAdopt
      ? await int.worktrees.adopt(phase.id, {
          dir: String(savedWorktree.dir ?? ''),
          branch: String(savedWorktree.branch ?? ''),
          baseBranch: String(savedWorktree.baseBranch ?? ''),
          ownerLabel: phase.name,
        })
      : await int.worktrees.allocate(phase.id, {
          slugHint: phase.name,
          ownerLabel: phase.name,
        });
    if (handle.status === 'active') {
      int.phaseWorktrees.set(phase.id, handle);
      phase.metadata = {
        ...phase.metadata,
        worktreeResume: {
          dir: handle.dir,
          branch: handle.branch,
          baseBranch: handle.baseBranch,
        },
      };
    } else if (canAdopt || int.graph.worktrees === true) {
      throw new Error('Saved Goal phase worktree is not active.');
    }
  } catch (error) {
    if (canAdopt || int.graph.worktrees === true) {
      await failPhaseAfterTasks(
        int,
        phase,
        `Cannot safely use phase worktree: ${toErrorMessage(error)}`,
      );
      return false;
    }
    // A fresh allocation failure may fall back to the shared tree.
  }
  return true;
}

/** Repairs allowed per gate; an invalid setting allows none. */
export function repairAttempts(value: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.min(Math.trunc(value), 100)
    : 0;
}

/** Output kept per verification attempt, and attempts kept per phase. */
const VERIFY_OUTPUT_LIMIT = 4000;
const VERIFY_ATTEMPT_LIMIT = 10;

/**
 * Record one verification verdict on the phase, so the outcome and the checker's output survive
 * with the saved graph instead of living only in transient events. Newest attempts are kept.
 */
function recordVerification(
  phase: PhaseNode,
  attempt: number,
  verdict: { ok: boolean; output?: string | undefined; skipped?: boolean | undefined },
): void {
  const previous = Array.isArray(phase.metadata?.['verificationAttempts'])
    ? (phase.metadata['verificationAttempts'] as unknown[])
    : [];
  // A new gate run (attempt 0) starts a fresh record.
  const kept = attempt === 0 ? [] : previous;
  phase.metadata = {
    ...phase.metadata,
    verificationAttempts: [
      ...kept,
      {
        attempt,
        ok: verdict.ok,
        // A skipped check passed only because nothing could be checked.
        ...(verdict.skipped ? { skipped: true } : {}),
        at: Date.now(),
        ...(verdict.output ? { output: keepTail(verdict.output, VERIFY_OUTPUT_LIMIT) } : {}),
      },
    ].slice(-VERIFY_ATTEMPT_LIMIT),
  };
}

/**
 * Run the verification gate for a phase whose tasks all succeeded. Verifies in
 * the phase's worktree; on failure, runs the repair pass and re-verifies, up to
 * `maxVerifyAttempts` repairs. Returns the final verdict. When no `verifyPhase`
 * callback is wired the gate is a no-op and always passes.
 */
export async function runPhaseVerifyGate(
  int: IntegrationContext,
  phase: PhaseNode,
  maxVerifyAttempts: number,
  isStopped: () => boolean,
): Promise<{ ok: boolean; output?: string | undefined }> {
  if (!int.ctx.verifyPhase) return { ok: true };
  const env = worktreeEnv(int, phase);

  const maxAttempts = repairAttempts(maxVerifyAttempts);

  for (let attempt = 0; attempt <= maxAttempts; attempt++) {
    if (isStopped()) return { ok: false, output: 'stopped before verification completed' };

    int.emit('phase.verifying', { phaseId: phase.id, name: phase.name, attempt });
    let verdict: { ok: boolean; output?: string | undefined; skipped?: boolean | undefined };
    try {
      verdict = await int.ctx.verifyPhase(phase, env);
    } catch (err) {
      verdict = { ok: false, output: toErrorMessage(err) };
    }
    if (isStopped()) return { ok: false, output: 'stopped before verification completed' };
    recordVerification(phase, attempt, verdict);
    if (verdict.ok) return { ok: true };

    int.emit('phase.verifyFailed', {
      phaseId: phase.id,
      name: phase.name,
      attempt,
      error: verdict.output,
    });

    // Out of attempts, no repair pass available, or aborted → give up.
    if (attempt >= maxAttempts || !int.ctx.repairPhase || isStopped()) {
      return { ok: false, output: verdict.output };
    }

    // After 2+ consecutive verification regressions (`attempt >= 1`), consult the
    // Brain so it can advise folding the failed attempt back (`session_branch`)
    // rather than spiraling deeper on broken edits.
    if (attempt >= 1 && int.ctx.brain) {
      const consecutiveFailures = attempt + 1;
      let decision: Awaited<ReturnType<typeof int.ctx.brain.decide>> | undefined;
      try {
        decision = await int.ctx.brain.decide({
          id: `goal-verify-regression-${phase.id}-${attempt}`,
          sessionId: int.ctx.sessionId,
          source: 'goal',
          question: `Phase "${phase.name}" hit ${consecutiveFailures} consecutive verification regressions. Fold failed attempt back via session_branch or continue repairing?`,
          context: [
            `Phase id: ${phase.id}`,
            `Consecutive verification failures: ${consecutiveFailures}`,
            // keepTail, not slice(): a raw cut could open on a lone low surrogate.
            `Latest verifier output:\n${keepTail(verdict.output ?? 'verification failed', 1200)}`,
          ].join('\n'),
          risk: 'low',
          fallback: 'continue',
          options: [
            {
              id: 'continue_repair',
              label: 'Continue in-place repair pass',
              consequence: 'Runs another repair attempt on the current working tree.',
              risk: 'low',
              recommended: true,
            },
            {
              id: 'fold_back',
              label: 'Fold failed attempt back to last passing checkpoint',
              consequence:
                'Stops spiraling repair edits and folds failure insights back via session_branch.',
              risk: 'medium',
            },
          ],
        });
      } catch {
        // Advisory consultation: fall back to continuing repair when Brain fails.
        decision = undefined;
      }
      // The consultation can take long (council, a person): a stop meanwhile ends the gate.
      if (isStopped()) return { ok: false, output: 'stopped before verification completed' };

      const foldAdvised =
        decision !== undefined &&
        (decision.type === 'deny' ||
          (decision.type === 'answer' && decision.optionId === 'fold_back'));
      phase.metadata = {
        ...phase.metadata,
        brainRegressionDecision: foldAdvised ? 'fold_back' : 'continue_repair',
        brainRegressionDecisionAt: Date.now(),
      };

      if (foldAdvised) {
        if (int.ctx.onFoldFailedAttempt) {
          await int.ctx
            .onFoldFailedAttempt(
              phase,
              verdict.output ?? 'verification failed',
              consecutiveFailures,
              env,
            )
            .catch(() => undefined);
        }
        return {
          ok: false,
          output: `Brain advised session_branch fold-back after ${consecutiveFailures} consecutive verification regressions${verdict.output ? `: ${verdict.output}` : ''}`,
        };
      }
    }

    int.emit('phase.repairing', { phaseId: phase.id, name: phase.name, attempt: attempt + 1 });
    try {
      await int.ctx.repairPhase(phase, verdict.output ?? 'verification failed', attempt + 1, env);
    } catch {
      // A failed repair is non-fatal: the next verifyPhase run will observe the
      // still-broken tree and the loop will exit with ok:false.
    }
  }
  return { ok: false };
}
