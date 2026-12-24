// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { emptyEngineState } from '../src/engine-state';
import { ProjectGoals } from '../src/ProjectGoals';

vi.mock('../src/desktop-i18n', () => ({ useDesktopText: () => ({ t: (key: string) => key }) }));
vi.mock('../src/ProjectMission', () => ({ ProjectMission: () => null }));
vi.mock('../src/GoalRevert', () => ({ GoalRevert: () => null }));
vi.mock('../src/GoalTaskWorkspace', () => ({ GoalTaskWorkspace: () => null }));

afterEach(() => vi.unstubAllGlobals());

it('does not carry the resume limits typed for one goal over to another', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const goals = [
    { id: 'goal-a', title: 'Goal A', status: 'stopped' },
    { id: 'goal-b', title: 'Goal B', status: 'stopped' },
  ];
  const state = {
    ...emptyEngineState,
    results: { 'goal.list': { goals } },
    goalStates: { 'goal-a': goals[0]!, 'goal-b': goals[1]! },
  };
  const send = vi.fn(async () => {});
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const click = async (label: string) => {
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label));
    if (!button) throw Error(`Missing ${label}: ${host.textContent}`);
    await act(async () => button.click());
  };
  try {
    await act(async () =>
      root.render(<ProjectGoals state={state} send={send} onKanban={() => {}} />),
    );
    await click('Goal A');
    const field = host.querySelector<HTMLInputElement>('[aria-label="goals.resumeTasksLabel"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '5');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click('goals.resume');
    expect(send).toHaveBeenLastCalledWith('goal.resume', {
      goalId: 'goal-a',
      budget: { maxTasks: 5 },
    });
    await click('goals.allGoals');
    await click('Goal B');
    await click('goals.resume');
    expect(send).toHaveBeenLastCalledWith('goal.resume', { goalId: 'goal-b' });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
