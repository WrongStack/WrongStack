import { beforeEach, expect, it, vi } from 'vitest';

const goal = vi.hoisted(() => ({ mergeGoalDelivery: vi.fn(), reviewGoalDelivery: vi.fn() }));
vi.mock('@wrongstack/goal', () => goal);

import { GoalDeliveryController, type GoalDeliveryHost } from '../src/server/goal-ws-delivery.js';

const tips = { branchSha: 'b'.repeat(40), baseSha: 'a'.repeat(40) };
const reply = vi.fn();
const merged = vi.fn(async () => {});
const host = {
  store: { load: async (id: string) => ({ id }), goalRunOwner: async () => null },
  projectRoot: '/p',
  allowMerge: true,
  reply,
  merged,
} as unknown as GoalDeliveryHost;
const answer = () => reply.mock.calls.at(-1)?.[0];
const merge = (payload: Record<string, unknown> = {}) => ({
  type: 'goal.merge',
  payload: { goalId: 'g', ...tips, ...payload },
});

beforeEach(() => {
  vi.clearAllMocks();
  goal.reviewGoalDelivery.mockResolvedValue({ branch: 'x' });
});

it('leaves other messages to the run controls', async () => {
  expect(await new GoalDeliveryController().handle(host, { type: 'goal.stop' })).toBe(false);
  expect(reply).not.toHaveBeenCalled();
});

it('refuses a merge where a click is no consent, and says so in the review', async () => {
  const controller = new GoalDeliveryController();
  const closed = { ...host, allowMerge: false };
  await controller.handle(closed, merge({ allowUnchecked: true }));
  expect(answer().payload).toMatchObject({
    ok: false,
    reason: expect.stringContaining('terminal'),
  });
  expect(goal.mergeGoalDelivery).not.toHaveBeenCalled();
  await controller.handle(closed, { type: 'goal.review', payload: { goalId: 'g' } });
  expect(answer().payload).toMatchObject({ ok: true, canMerge: false });
});

it('merges nothing without the tips of a review', async () => {
  const controller = new GoalDeliveryController();
  for (const payload of [{ branchSha: undefined }, { baseSha: 'main' }, { goalId: '../x' }]) {
    await controller.handle(host, merge(payload));
    expect(answer()).toMatchObject({ type: 'goal.merged', payload: { ok: false } });
  }
  expect(goal.mergeGoalDelivery).not.toHaveBeenCalled();
});

it('does not wait for the check, and runs one merge of a Goal at a time', async () => {
  let finish = (_: unknown) => {};
  goal.mergeGoalDelivery.mockReturnValue(new Promise((resolve) => (finish = resolve)));
  const controller = new GoalDeliveryController();
  await controller.handle(host, merge());
  await controller.handle(host, merge());
  expect(answer().payload.reason).toBe('This Goal is being merged now.');
  await vi.waitFor(() => expect(goal.mergeGoalDelivery).toHaveBeenCalledTimes(1));
  const { signal, allowUnchecked, review } = goal.mergeGoalDelivery.mock.calls[0]?.[0] ?? {};
  expect({ allowUnchecked, review }).toEqual({ allowUnchecked: false, review: tips });
  controller.dispose();
  expect(signal.aborted).toBe(true);
  finish({ ok: true, sha: 'c', base: 'main', check: { ok: true } });
  await vi.waitFor(() => expect(merged).toHaveBeenCalledTimes(1));
  expect(answer()).toMatchObject({ type: 'goal.merged', payload: { goalId: 'g', ok: true } });
});

it('repeats no check that gave no verdict, but only for the same tips', async () => {
  const controller = new GoalDeliveryController();
  goal.mergeGoalDelivery.mockResolvedValue({ ok: false, unchecked: true, reason: 'timed out' });
  const run = async (payload?: Record<string, unknown>) => {
    const before = reply.mock.calls.length;
    await controller.handle(host, merge(payload));
    await vi.waitFor(() => expect(reply.mock.calls.length).toBe(before + 1));
    await new Promise((resolve) => setImmediate(resolve));
    return goal.mergeGoalDelivery.mock.calls.at(-1)?.[0];
  };
  expect((await run()).verify).toBeUndefined();
  expect((await run({ allowUnchecked: true, baseSha: 'd'.repeat(40) })).verify).toBeUndefined();
  const again = await run({ allowUnchecked: true, baseSha: 'd'.repeat(40) });
  expect(await again.verify()).toEqual({ ok: true, skipped: true, note: 'timed out' });
});
