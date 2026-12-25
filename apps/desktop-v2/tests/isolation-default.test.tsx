// @vitest-environment jsdom
/** Work goes to worktrees unless the person says otherwise, as in the WebUI and the CLI. */
import { act, createElement, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { emptyEngineState, reduceEngine } from '../src/engine-state';
import { ProjectGoals } from '../src/ProjectGoals';
import { ProjectSdd } from '../src/ProjectSdd';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function isolationBox(page: ReactElement, open?: RegExp) {
  const host = document.createElement('div');
  const root = createRoot(host);
  await act(async () => root.render(page));
  if (open) {
    const button = [...host.querySelectorAll('button')].find((b) => open.test(b.textContent ?? ''));
    await act(async () => button?.click());
  }
  const label = [...host.querySelectorAll('label')].find((row) =>
    row.textContent?.includes('Isolate work in Git worktrees'),
  );
  const checked = label?.querySelector('input')?.checked;
  await act(async () => root.unmount());
  return checked;
}

it('is on for a new SDD run and a new Goal', async () => {
  const state = reduceEngine(emptyEngineState, {
    type: 'sdd.spec.snapshot',
    payload: { sessionId: 'a', title: 'A', phase: 'task_review' },
  });
  const send = async () => {};
  const sdd = createElement(ProjectSdd, { state, send, http: async () => ({}) });
  expect(await isolationBox(sdd)).toBe(true);
  const goals = createElement(ProjectGoals, { state: emptyEngineState, send, onKanban: () => {} });
  expect(await isolationBox(goals, /new goal/i)).toBe(true);
});
