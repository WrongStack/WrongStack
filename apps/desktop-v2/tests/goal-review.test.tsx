// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyEngineState } from '../src/engine-state';
import { ProjectGoals } from '../src/ProjectGoals';
import { surfaceI18n } from '../src/surface-i18n';

vi.mock('../src/ProjectMission', () => ({ ProjectMission: () => null }));
vi.mock('../src/GoalTaskWorkspace', () => ({ GoalTaskWorkspace: () => null }));
afterEach(() => vi.unstubAllGlobals());

it('reviews a finished Goal that has a branch, and merges the tips that it showed', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  await surfaceI18n.changeLanguage('en');
  const goals = [
    { id: 'g-branch', title: 'With branch', status: 'completed', branch: 'wstack/goal' },
    { id: 'g-plain', title: 'In place', status: 'completed', branch: null },
  ];
  const state = (results: Record<string, Record<string, unknown>> = {}) => ({
    ...emptyEngineState,
    results: { 'goal.list': { goals }, ...results },
    goalStates: { 'g-branch': goals[0]!, 'g-plain': goals[1]! },
  });
  const send = vi.fn(async () => {});
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const show = (current: ReturnType<typeof state>) =>
    act(async () => root.render(<ProjectGoals state={current} send={send} onKanban={() => {}} />));
  const find = (label: string) =>
    [...host.querySelectorAll('button')].find((entry) => entry.textContent?.includes(label));
  try {
    await show(state());
    await act(async () => find('In place')?.click());
    expect(find('Review changes')).toBeUndefined();
    await act(async () => find('All goals')?.click());
    await act(async () => find('With branch')?.click());
    await act(async () => find('Review changes')?.click());
    expect(send).toHaveBeenLastCalledWith('goal.review', { goalId: 'g-branch' });
    const review = {
      branch: 'wstack/goal',
      base: 'main',
      branchSha: 'b',
      baseSha: 'a',
      baseAhead: 0,
      commits: ['1 work'],
      files: [{ path: 'a.ts', insertions: 1, deletions: 0 }],
      blockers: [],
    };
    await show(state({ 'goal.reviewed': { goalId: 'g-branch', ok: true, review } }));
    await act(async () => find('Merge')?.click());
    expect(send).toHaveBeenLastCalledWith('goal.merge', {
      goalId: 'g-branch',
      branchSha: 'b',
      baseSha: 'a',
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
