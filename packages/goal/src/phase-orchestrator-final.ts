/**
 * The final gate of a Goal: verify the combined result and, when it fails,
 * let a repair agent try in a checkout of its own. Only a repair that passed
 * the same check is integrated; anything else stays on its branch for review.
 *
 * @module goal/phase-orchestrator-final
 */
import { toErrorMessage } from '@wrongstack/core/utils';
import type { WorktreeHandle } from '@wrongstack/worktree';
import type { GoalCheckoutVerification } from './checkout-verifier.js';
import { repairAttempts } from './phase-orchestrator-gates.js';
import type { IntegrationContext } from './phase-orchestrator-integration.js';
import { truncate } from './phase-orchestrator-queries.js';

type Env = { cwd?: string | undefined; branch?: string | undefined };

/**
 * What a repair agent is told. The failure can be older than the Goal, and an
 * agent asked only to make it pass would then rewrite code nobody asked about.
 */
export function buildFinalRepairPrompt(goal: string, failure: string, attempt: number): string {
  return [
    'All phases of an autonomous build are finished and combined, but the final check of the',
    'combined result failed. You are repairing it.',
    `Overall goal: ${goal}`,
    `Attempt: ${attempt}`,
    '',
    'Output of the failed check:',
    '```',
    truncate(failure, 4_000),
    '```',
    '',
    'First find out whether the work done for this goal caused the failure; the git history of',
    'this checkout shows that work. If the failure existed before the goal, or has nothing to do',
    'with it, change NOTHING and say so.',
    'Otherwise fix the root cause in THIS working directory and run the failed check again. Do',
    'not delete, skip or weaken tests, types or lint rules to make it pass.',
    'End with one or two sentences: what you changed, or why you changed nothing.',
  ].join('\n');
}

async function verify(
  int: IntegrationContext,
  env: Env | undefined,
): Promise<GoalCheckoutVerification> {
  try {
    return (await int.ctx.verifyGoal?.(int.graph, env)) ?? { ok: true };
  } catch (err) {
    // The check itself broke; editing code cannot fix that.
    return { ok: false, blocked: true, output: toErrorMessage(err) };
  }
}

/** A repair counts only when it proves what failed: a lost or hanging test is no fix. */
function proves(first: GoalCheckoutVerification, now: GoalCheckoutVerification): boolean {
  return now.ok && !now.skipped && (first.tests !== 'failed' || now.tests === 'passed');
}

/** Verify the combined result, with up to `maxVerifyAttempts` repairs. */
export async function runFinalGate(
  int: IntegrationContext,
  maxVerifyAttempts: number,
  isStopped: () => boolean,
): Promise<GoalCheckoutVerification> {
  const first = await verify(int, undefined);
  const attempts = repairAttempts(maxVerifyAttempts);
  if (first.ok || first.blocked || !int.ctx.repairGoal || attempts === 0 || isStopped())
    return first;

  let handle: WorktreeHandle | undefined;
  if (int.worktrees) {
    try {
      handle = await int.worktrees.allocate(`final-repair:${int.graph.id}`, {
        slugHint: 'final-repair',
        ownerLabel: 'Final repair',
      });
    } catch (err) {
      return withNote(first, `No repair was tried: ${toErrorMessage(err)}`);
    }
    if (handle.status !== 'active')
      return withNote(first, `No repair was tried: ${handle.lastError ?? 'no checkout'}`);
  }
  const env = handle ? { cwd: handle.dir, branch: handle.branch } : undefined;
  let last = first;
  let note = '';
  let integrated = false;
  try {
    for (let attempt = 1; attempt <= attempts && !isStopped(); attempt++) {
      let said: string;
      try {
        said =
          (await int.ctx.repairGoal(last.output ?? 'the final check failed', attempt, env)) || '';
      } catch (err) {
        note = `Repair attempt ${attempt} ended early: ${toErrorMessage(err)}`;
        break;
      }
      note = said ? `Repair attempt ${attempt} reported: ${truncate(said, 600)}` : '';
      if (isStopped()) break;
      if (handle && int.worktrees) {
        const saved = await int.worktrees.commitAll(handle, `goal final repair ${attempt}`);
        if (saved.error) {
          note = `The repair could not be committed: ${saved.error.trim()}`;
          break;
        }
        // Nothing changed, so the same check would fail the same way again.
        if (!saved.committed) break;
      }
      const now = await verify(int, env);
      if (isStopped()) break;
      if (proves(first, now)) {
        const refused = handle ? await integrate(int, handle) : undefined;
        if (refused === undefined) {
          integrated = true;
          return now;
        }
        note = `The repair passed but was not merged: ${refused}`;
        break;
      }
      last = now.ok
        ? {
            ...first,
            output: `${first.output}\nAfter the repair the check gave no verdict: ${now.note ?? 'the tests no longer run'}`,
          }
        : now;
      if (now.blocked) break;
    }
    const kept = handle && !isStopped() ? `The attempt is kept on branch ${handle.branch}.` : '';
    return withNote(last, [note, kept].filter(Boolean).join(' '));
  } catch (err) {
    return withNote(last, `The repair stopped: ${toErrorMessage(err)}`);
  } finally {
    if (handle) await int.worktrees?.release(handle, { keep: !integrated }).catch(() => {});
  }
}

function withNote(verdict: GoalCheckoutVerification, note: string): GoalCheckoutVerification {
  return note ? { ...verdict, output: `${verdict.output ?? ''}\n${note}`.trim() } : verdict;
}

/** Merge a proven repair into the Goal branch; the reason when that is refused. */
async function integrate(
  int: IntegrationContext,
  handle: WorktreeHandle,
): Promise<string | undefined> {
  const { worktrees, graph } = int;
  if (!worktrees) return undefined;
  // The check may have written files of its own, as it may in a phase.
  const saved = await worktrees.commitAll(handle, 'goal final repair');
  if (saved.error) return saved.error.trim();
  const subject = 'Goal integration ' + crypto.randomUUID();
  const result = await worktrees.merge(handle, { squash: true, message: subject });
  if (!result.ok) return result.stderr?.trim() || 'merge failed';
  const owned = await worktrees.baseHead?.(handle, subject);
  if (owned) {
    graph.integrationCommits ??= [];
    graph.integrationCommits.push(owned);
  }
  await int.ctx.onIntegration?.();
  return undefined;
}
