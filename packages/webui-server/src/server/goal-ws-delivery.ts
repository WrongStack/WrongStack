import { toErrorMessage } from '@wrongstack/core/utils';
import {
  type GoalDeliveryReview,
  mergeGoalDelivery,
  type PhaseStore,
  reviewGoalDelivery,
} from '@wrongstack/goal';

/**
 * Review and merge of a finished Goal for the WebUI and Desktop. A merge names
 * the two tips that the person saw, so an answer to an older review is refused.
 * Whether a merge is taken at all is the host's choice: an agent
 * that reaches this server could send the same message.
 */
export interface GoalDeliveryHost {
  store: PhaseStore;
  projectRoot: string | undefined;
  /** Whether a click is good enough as the consent to merge. */
  allowMerge: boolean;
  /** To the client that asked. */
  reply: (frame: { type: string; payload: Record<string, unknown> }) => void;
  /** To every client, once a merge changed the project. */
  merged: () => Promise<void>;
}

const GOAL_ID_RE = /^[a-zA-Z0-9_-]{1,200}$/;
const SHA_RE = /^[a-f\d]{40,64}$/;

export class GoalDeliveryController {
  private readonly running = new Map<string, AbortController>();
  /** Tips whose combined result gave no verdict: asking again would only repeat the wait. */
  private readonly noVerdict = new Map<string, { tips: string; reason: string }>();

  /** True when the message was a delivery message, which is then answered here. */
  async handle(
    host: GoalDeliveryHost,
    msg: { type: string; payload?: Record<string, unknown> | undefined },
  ): Promise<boolean> {
    if (msg.type !== 'goal.review' && msg.type !== 'goal.merge') return false;
    const payload = msg.payload ?? {};
    const goalId = typeof payload['goalId'] === 'string' ? payload['goalId'] : '';
    const answer = msg.type === 'goal.review' ? 'goal.reviewed' : 'goal.merged';
    const refuse = (reason: string) =>
      host.reply({ type: answer, payload: { goalId, ok: false, reason } });
    if (!GOAL_ID_RE.test(goalId)) refuse('Invalid Goal id.');
    else if (!host.projectRoot) refuse('This server has no project folder.');
    else if (msg.type === 'goal.merge' && !host.allowMerge)
      refuse(`Merge it in the terminal: /goal merge ${goalId}`);
    else if (this.running.has(goalId)) refuse('This Goal is being merged now.');
    else if (msg.type === 'goal.review') await this.review(host, host.projectRoot, goalId, refuse);
    // The check takes as long as the project's tests; other messages must not wait for it.
    else void this.merge(host, host.projectRoot, goalId, payload, refuse);
    return true;
  }

  dispose(): void {
    for (const controller of this.running.values()) controller.abort();
  }

  private async review(
    host: GoalDeliveryHost,
    projectRoot: string,
    goalId: string,
    refuse: (reason: string) => void,
  ): Promise<void> {
    try {
      const graph = await host.store.load(goalId);
      if (!graph) return refuse('Goal not found.');
      const review: GoalDeliveryReview = await reviewGoalDelivery(
        projectRoot,
        graph,
        await host.store.goalRunOwner(graph),
      );
      host.reply({
        type: 'goal.reviewed',
        payload: { goalId, ok: true, canMerge: host.allowMerge, review },
      });
    } catch (err) {
      refuse(toErrorMessage(err));
    }
  }

  private async merge(
    host: GoalDeliveryHost,
    projectRoot: string,
    goalId: string,
    payload: Record<string, unknown>,
    refuse: (reason: string) => void,
  ): Promise<void> {
    const { branchSha, baseSha } = payload;
    if (
      typeof branchSha !== 'string' ||
      typeof baseSha !== 'string' ||
      !SHA_RE.test(branchSha) ||
      !SHA_RE.test(baseSha)
    )
      return refuse('Review the Goal before merging it.');
    const allowUnchecked = payload['allowUnchecked'] === true;
    const tips = `${branchSha}:${baseSha}`;
    const known = this.noVerdict.get(goalId);
    const controller = new AbortController();
    this.running.set(goalId, controller);
    try {
      const graph = await host.store.load(goalId);
      if (!graph) return refuse('Goal not found.');
      const result = await mergeGoalDelivery({
        projectRoot,
        store: host.store,
        graph,
        review: { branchSha, baseSha },
        allowUnchecked,
        signal: controller.signal,
        ...(allowUnchecked && known?.tips === tips
          ? { verify: async () => ({ ok: true, skipped: true, note: known.reason }) }
          : {}),
      });
      if (!result.ok && result.unchecked)
        this.noVerdict.set(goalId, { tips, reason: result.reason });
      else this.noVerdict.delete(goalId);
      host.reply({
        type: 'goal.merged',
        payload: result.ok
          ? { goalId, ok: true, sha: result.sha, base: result.base, note: result.check.note }
          : { goalId, ...result },
      });
      if (result.ok) await host.merged();
    } catch (err) {
      refuse(toErrorMessage(err));
    } finally {
      this.running.delete(goalId);
    }
  }
}
