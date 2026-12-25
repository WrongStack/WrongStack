import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { GoalDeliveryReview } from '@wrongstack/goal';
import {
  GoalDelivery,
  type GoalMergedReply,
  type GoalReviewedReply,
} from '@wrongstack/project-surfaces/goals/GoalDelivery';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { i18n } from '@/i18n';

const review: NonNullable<GoalReviewedReply['review']> = {
  branch: 'wstack/goal-1',
  base: 'main',
  branchSha: 'b'.repeat(40),
  baseSha: 'a'.repeat(40),
  baseAhead: 0,
  commits: ['1234567 work'],
  files: [{ path: 'src/a.ts', insertions: 3, deletions: 1 }],
  blockers: [],
};
// The panel describes the review itself; this breaks when the engine's differs.
const fromEngine = (value: GoalDeliveryReview): GoalReviewedReply['review'] => value;
void fromEngine;
const tips = { goalId: 'g1', branchSha: review.branchSha, baseSha: review.baseSha };
const send = vi.fn();
let view: ReturnType<typeof render>;
let replies: { reviewed?: GoalReviewedReply; merged?: GoalMergedReply } = {};

const panel = () => (
  <GoalDelivery goalId="g1" reviewed={replies.reviewed} merged={replies.merged} send={send} />
);
const answer = (next: typeof replies) => {
  replies = { ...replies, ...next };
  view.rerender(panel());
};
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });

beforeEach(async () => {
  await i18n.changeLanguage('en');
  send.mockReset();
  replies = {};
  view = render(panel());
});
afterEach(cleanup);

it('merges only after a click, and names the tips that were shown', () => {
  click('Review changes');
  expect(send.mock.calls).toEqual([['goal.review', { goalId: 'g1' }]]);
  answer({ reviewed: { goalId: 'g1', ok: true, canMerge: true, review } });
  expect(screen.getByText('src/a.ts', { exact: false })).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
  click('Merge');
  expect(send).toHaveBeenLastCalledWith('goal.merge', tips);
  expect((button('Merge') as HTMLButtonElement).disabled).toBe(true);
  answer({ merged: { goalId: 'g1', ok: true, sha: 'c'.repeat(40), base: 'main' } });
  expect(screen.getByRole('status').textContent).toContain('Merged into main. cccccccccc');
  expect(button('Merge')).toBeNull();
});

it('asks again before it merges a result that gave no verdict', () => {
  click('Review changes');
  answer({ reviewed: { goalId: 'g1', ok: true, canMerge: true, review } });
  click('Merge');
  answer({ merged: { goalId: 'g1', ok: false, unchecked: true, reason: 'The tests timed out.' } });
  expect(screen.getByRole('alert').textContent).toContain('The tests timed out.');
  expect(send).toHaveBeenCalledTimes(2);
  click('Merge without a check');
  expect(send).toHaveBeenLastCalledWith('goal.merge', { ...tips, allowUnchecked: true });
});

it('offers no merge while something blocks it', () => {
  click('Review changes');
  answer({
    reviewed: {
      goalId: 'g1',
      ok: true,
      canMerge: true,
      review: { ...review, blockers: ['Dirty.'] },
    },
  });
  expect(screen.getByText('Dirty.')).toBeTruthy();
  expect(button('Merge')).toBeNull();
});

it('ignores replies about another Goal and replies from before it opened', () => {
  click('Review changes');
  answer({ reviewed: { goalId: 'other', ok: true, canMerge: true, review } });
  expect(button('Merge')).toBeNull();
  answer({ reviewed: { goalId: 'g1', ok: true, canMerge: true, review } });
  view.unmount();
  view = render(panel());
  expect(button('Merge')).toBeNull();
});

it('names the terminal command when the server takes no merge', () => {
  click('Review changes');
  answer({ reviewed: { goalId: 'g1', ok: true, canMerge: false, review } });
  expect(screen.getByText('/goal merge g1')).toBeTruthy();
  expect(button('Merge')).toBeNull();
});
