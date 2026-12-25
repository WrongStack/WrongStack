/** `/goal merge` acts only on a code that a person read on the screen. */
import type { PhaseGraph, PhaseStore } from '@wrongstack/goal';
import { beforeEach, expect, it, vi } from 'vitest';

const goal = vi.hoisted(() => ({ review: vi.fn(), merge: vi.fn() }));
vi.mock('@wrongstack/goal', () => ({
  reviewGoalDelivery: goal.review,
  mergeGoalDelivery: goal.merge,
}));
const { runGoalDelivery } = await import('../src/slash-commands/goal-delivery.js');

const graph = { id: 'g-1', title: 'Feature' } as PhaseGraph;
const store = {
  listGoals: async () => [{ id: 'g-1', status: 'completed' }],
  load: async () => graph,
  goalRunOwner: async () => null,
} as unknown as PhaseStore;
const run = (command: string, ...rest: string[]) => runGoalDelivery(store, '/p', command, rest);
const codeIn = (text: string | undefined) => /\/goal merge (\w{5})$/m.exec(text ?? '')?.[1] ?? '';

const review = {
  goalId: 'g-1',
  title: 'Feature',
  branch: 'wstack/ap/g',
  base: 'main',
  branchSha: 'a',
  baseSha: 'b',
  baseAhead: 0,
  commits: ['abc work'],
  files: [{ path: 'x.ts', insertions: 2, deletions: 1 }],
  blockers: [] as string[],
};

beforeEach(() => {
  vi.useRealTimers();
  goal.review.mockReset().mockResolvedValue(review);
  goal.merge.mockReset().mockResolvedValue({ ok: true, sha: null, base: 'main', check: {} });
});

it('merges with the printed code, once, and never without it', async () => {
  const shown = await run('merge');
  expect(shown).toContain('x.ts (+2 -1)');
  expect(goal.merge).not.toHaveBeenCalled();
  expect(await run('review')).not.toMatch(/\/goal merge \w{5}$/m);
  for (const word of ['g-1', 'yes', '--yes']) await run('merge', word);
  expect(goal.merge).not.toHaveBeenCalled();

  const code = codeIn(await run('merge', 'g-1'));
  expect(await run('merge', codeIn(shown))).toContain('Goal not found');
  expect(await run('merge', code)).toContain('Merged "Feature" into "main"');
  expect(goal.merge).toHaveBeenCalledOnce();
  expect(goal.merge.mock.calls[0]?.[0]).toMatchObject({ review, allowUnchecked: false });
  await run('merge', code);
  expect(goal.merge).toHaveBeenCalledOnce();
});

it('lets a code expire', async () => {
  vi.useFakeTimers();
  const code = codeIn(await run('merge'));
  vi.advanceTimersByTime(16 * 60_000);
  await run('merge', code);
  expect(goal.merge).not.toHaveBeenCalled();
});

it('asks again before an unchecked merge', async () => {
  goal.merge.mockResolvedValueOnce({ ok: false, unchecked: true, reason: 'took too long' });
  const refused = await run('merge', codeIn(await run('merge')));
  expect(refused).toContain('your folder is unchanged. took too long');
  await run('merge', codeIn(refused));
  expect(goal.merge.mock.calls[1]?.[0]).toMatchObject({ allowUnchecked: true });
});

it('offers no code while something blocks the merge, and leaves mission texts alone', async () => {
  goal.review.mockResolvedValue({ ...review, blockers: ['The Goal is failed.'] });
  expect(codeIn(await run('merge'))).toBe('');
  expect(await run('merge', 'the', 'two', 'parsers')).toBeUndefined();
  expect(await run('review', 'the', 'code')).toBeUndefined();
});
