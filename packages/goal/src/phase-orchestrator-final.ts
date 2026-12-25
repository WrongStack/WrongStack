/**
 * The final gate of a Goal: verify the combined result and, when it fails,
 * let a repair agent try in a checkout of its own. Only a repair that passed
 * the same check is integrated; anything else stays on its branch for review.
 *
 * @module goal/phase-orchestrator-final
 */
import { realpath } from 'node:fs/promises';
import { dirname } from 'node:path';
import { toErrorMessage } from '@wrongstack/core/utils';
import { runVcs } from '@wrongstack/core/vcs';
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

/**
 * Verify the combined result, with up to `maxVerifyAttempts` repairs. Both use
 * a checkout of their own: tests may write files, and in the Goal checkout
 * those would block the merge of a repair and later of the whole Goal.
 */
export async function runFinalGate(
  int: IntegrationContext,
  maxVerifyAttempts: number,
  isStopped: () => boolean,
): Promise<GoalCheckoutVerification> {
  const handle = await allocateCheckout(int);
  const env = handle ? { cwd: handle.dir, branch: handle.branch } : undefined;
  /** Whether the checkout holds a repair that is worth keeping. */
  let keep = false;
  /** Once any repair attempt commits edits, keep the branch even if a later attempt makes no edits. */
  let hasCommitted = false;
  try {
    const first = await verify(int, env);
    if (handle) await dropLeftovers(handle);
    const attempts = repairAttempts(maxVerifyAttempts);
    if (first.ok || first.blocked || !int.ctx.repairGoal || attempts === 0 || isStopped())
      return first;
    let last = first;
    let note = '';
    try {
      for (let attempt = 1; attempt <= attempts && !isStopped(); attempt++) {
        const failure = last.output ?? 'the final check failed';
        keep = true; // An agent that ends early leaves its edits behind.
        const said = (await int.ctx.repairGoal(failure, attempt, env)) || '';
        note = said ? `Repair attempt ${attempt} reported: ${truncate(said, 600)}` : '';
        if (isStopped()) break;
        if (handle && int.worktrees) {
          const saved = await int.worktrees.commitAll(handle, `goal final repair ${attempt}`);
          if (saved.error) {
            note = `The repair could not be committed: ${saved.error.trim()}`;
            break;
          }
          if (saved.committed) hasCommitted = true;
          keep = hasCommitted;
          // Nothing changed, so the same check would fail the same way again.
          if (!saved.committed) break;
        }
        const now = await verify(int, env);
        if (handle) await dropLeftovers(handle);
        if (isStopped()) break;
        if (proves(first, now)) {
          const refused = handle ? await integrate(int, handle) : undefined;
          if (refused === undefined) {
            keep = false;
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
    } catch (err) {
      note = `The repair stopped: ${toErrorMessage(err)}`;
    }
    const kept =
      handle && keep && !isStopped() ? `The attempt is kept on branch ${handle.branch}.` : '';
    return withNote(last, [note, kept].filter(Boolean).join(' '));
  } finally {
    if (handle) await int.worktrees?.release(handle, { keep }).catch(() => {});
  }
}

/** Without a checkout of its own the gate works in the combined tree itself. */
async function allocateCheckout(int: IntegrationContext): Promise<WorktreeHandle | undefined> {
  try {
    const handle = await int.worktrees?.allocate(`final-check:${int.graph.id}`, {
      slugHint: 'final-check',
      ownerLabel: 'Final check',
    });
    return handle?.status === 'active' ? handle : undefined;
  } catch (err) {
    int.logger.warn(`No checkout for the final check: ${toErrorMessage(err)}`);
    return undefined;
  }
}

/**
 * Put the gate's own checkout back to its commit; ignored files may stay. Git
 * looks for a repository in the folders above when this one lost its `.git`,
 * and a reset there would destroy the user's work: the ceiling stops that.
 */
async function dropLeftovers(handle: WorktreeHandle): Promise<void> {
  const env = { GIT_CEILING_DIRECTORIES: dirname(handle.dir) };
  const git = (...args: string[]) => runVcs('git', args, handle.dir, { env, checkout: true });
  const top = await git('rev-parse', '--show-toplevel');
  if (top.code !== 0 || (await realpath(top.stdout.trim())) !== (await realpath(handle.dir)))
    return;
  await git('reset', '--hard', '--quiet');
  await git('clean', '-ffdq');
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
