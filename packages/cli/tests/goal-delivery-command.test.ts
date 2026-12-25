/** `/goal merge` acts only on a key press at the terminal's yes/no question. */
import type { PhaseGraph, PhaseStore } from '@wrongstack/goal';
import { beforeEach, expect, it, vi } from 'vitest';
import { createCommandHostAdapters } from '../src/wiring/command-host-adapters.js';

const goal = vi.hoisted(() => ({
  review: vi.fn(),
  merge: vi.fn(),
  preview: vi.fn(),
  open: vi.fn(),
}));
vi.mock('@wrongstack/goal', async (original) => ({
  ...(await original<object>()),
  reviewGoalDelivery: goal.review,
  mergeGoalDelivery: goal.merge,
  previewGoalPullRequest: goal.preview,
  openGoalPullRequest: goal.open,
}));
const { runGoalDelivery } = await import('../src/slash-commands/goal-delivery.js');

const graph = { id: 'g-1', title: 'Feature' } as PhaseGraph;
const store = {
  listGoals: async () => [{ id: 'g-1', status: 'completed' }],
  load: async () => graph,
  goalRunOwner: async () => null,
} as unknown as PhaseStore;
const confirm = vi.fn(async (_question: string, _defaultYes?: boolean) => true as boolean | null);
const run = (command: string, ...rest: string[]) =>
  runGoalDelivery(store, '/p', command, rest, confirm);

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
  confirm.mockReset().mockResolvedValue(true);
  goal.review.mockReset().mockResolvedValue(review);
  goal.merge.mockReset().mockResolvedValue({ ok: true, sha: null, base: 'main', check: {} });
});

it('shows the change in the question and merges only after a yes, which is not the default', async () => {
  expect(await run('review')).toContain('x.ts (+2 -1)');
  expect(confirm).not.toHaveBeenCalled();
  for (const answer of [false, null]) {
    confirm.mockResolvedValueOnce(answer);
    expect(await run('merge')).toBe('Not merged.');
  }
  expect(goal.merge).not.toHaveBeenCalled();
  expect(await run('merge', 'g-1')).toContain('Merged "Feature" into "main"');
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('x.ts (+2 -1)'), false);
  expect(goal.merge.mock.calls[0]?.[0]).toMatchObject({ review, allowUnchecked: false });
});

it('shows no control characters of a commit or file name in the question', async () => {
  goal.review.mockResolvedValue({
    ...review,
    commits: ['abc \u001b[2Jwork'],
    files: [{ path: 'x\n  fake → main\u202e.ts', insertions: 2, deletions: 1 }],
  });
  await run('merge');
  const question = confirm.mock.calls.at(-1)?.[0] ?? '';
  expect(question).toContain('    abc work\n');
  expect(question).toContain('    x fake → main.ts (+2 -1)\n');
});

it('takes no flag for an answer, and none without a terminal', async () => {
  confirm.mockResolvedValue(false);
  for (const word of ['--yes', '-y', 'yes']) await run('merge', word);
  const text = await runGoalDelivery(store, '/p', 'merge', ['g-1'], undefined);
  expect(text).toContain('interactive terminal');
  // The real adapter: with no TUI and no TTY it answers no, whatever the default.
  const tty = Object.getOwnPropertyDescriptor(process.stdin, 'isTTY');
  Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
  try {
    const host = createCommandHostAdapters({ interruptController: {}, reader: {} } as never);
    await runGoalDelivery(store, '/p', 'merge', ['g-1'], host.confirm);
  } finally {
    if (tty) Object.defineProperty(process.stdin, 'isTTY', tty);
    else delete (process.stdin as { isTTY?: boolean }).isTTY;
  }
  expect(goal.merge).not.toHaveBeenCalled();
});

it('asks again before an unchecked merge, without running the check twice', async () => {
  goal.merge.mockResolvedValueOnce({ ok: false, unchecked: true, reason: 'took too long' });
  confirm.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await run('merge')).toBe('Not merged; your folder is unchanged. took too long');
  expect(goal.merge).toHaveBeenCalledOnce();

  goal.merge.mockResolvedValueOnce({ ok: false, unchecked: true, reason: 'took too long' });
  await run('merge');
  const last = goal.merge.mock.lastCall?.[0];
  expect(last).toMatchObject({ allowUnchecked: true });
  expect(await last.verify()).toMatchObject({ ok: true, skipped: true, note: 'took too long' });
});

it('asks nothing while something blocks the merge, and leaves mission texts alone', async () => {
  goal.review.mockResolvedValue({ ...review, blockers: ['The Goal is failed.'] });
  expect(await run('merge')).toContain('The Goal is failed.');
  expect(confirm).not.toHaveBeenCalled();
  expect(await run('merge', 'the', 'two', 'parsers')).toBeUndefined();
  expect(await run('review', 'the', 'code')).toBeUndefined();
});

it('is reached through /goal', async () => {
  const { buildGoalCommand } = await import('../src/slash-commands/goal.js');
  const command = buildGoalCommand({
    projectRoot: '/p',
    paths: { projectAutophase: '/nowhere/runs', projectGoal: '/nowhere/goal.json' },
  } as never);
  expect((await command.run('merge'))?.message).toContain('No finished Goal is waiting');
  expect((await command.run('review zzzzz-1'))?.message).toContain('Goal not found');
});

it('publishes a pull request only after a yes to the whole text', async () => {
  const plan = {
    goalId: 'g-1',
    remote: 'origin',
    remoteUrl: 'https://github.com/acme/app.git',
    repository: 'github.com/acme/app',
    branch: 'wstack/ap/g',
    base: 'main',
    branchSha: 'abcdef1234567',
    commits: ['abc work'],
    files: 1,
    title: 'Feature',
    body: 'Phases:\n\n- `Build`\n',
    blockers: [] as string[],
  };
  goal.preview.mockResolvedValue(plan);
  goal.open.mockReset().mockResolvedValue({ ok: true, url: 'https://x/pull/1', updated: false });
  confirm.mockResolvedValueOnce(false);
  expect(await run('pr')).toBe('Not published.');
  expect(await runGoalDelivery(store, '/p', 'pr', ['g-1'], undefined)).toContain(
    'interactive terminal',
  );
  expect(goal.open).not.toHaveBeenCalled();
  expect(await run('pr')).toBe('✓ Opened https://x/pull/1');
  const [question, defaultYes] = confirm.mock.calls.at(-1) ?? [];
  for (const part of [plan.remoteUrl, 'abcdef1234', plan.title, '- `Build`', plan.repository])
    expect(question).toContain(part);
  expect(defaultYes).toBe(false);
  expect(goal.open.mock.calls[0]?.[0]).toMatchObject({ plan });
  goal.preview.mockResolvedValue({ ...plan, blockers: ['No git remote.'] });
  expect(await run('pr')).toContain('⛔ No git remote.');
  expect(goal.open).toHaveBeenCalledTimes(1);
  expect(await run('pr', 'the', 'parser')).toBeUndefined();
});
