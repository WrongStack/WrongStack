// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EngineCommand } from '../src/engine-operations';
import { type RosterState, useProjectRoster } from '../src/useProjectRoster';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const ignore = () => {};
let reads = 0;
const command = (async (type: string) => {
  if (type === 'agent-roster.list') reads++;
  return {};
}) as unknown as EngineCommand;
let state!: RosterState;
function Harness({ events }: { events: Record<string, Record<string, unknown>> }) {
  state = useProjectRoster({
    command,
    projectId: 'project-1',
    projectName: 'Project',
    events,
    sessions: [],
    onPrepare: ignore,
    onNewSession: ignore,
    onOpenFile: ignore,
  });
  return null;
}
let root: ReturnType<typeof createRoot>;
const show = (events: Record<string, Record<string, unknown>>) =>
  act(async () => root.render(<Harness events={events} />));
const advance = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
beforeEach(async () => {
  vi.useFakeTimers();
  reads = 0;
  root = createRoot(document.createElement('div'));
  await show({});
  await advance(0);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});
/** Start an action, deliver an update while it runs, then let it finish. */
async function updateDuring(action: () => Promise<void>) {
  let finish!: () => void;
  let running!: Promise<void>;
  await act(async () => {
    running = state.run(async () => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      await action();
    });
  });
  await show({ 'agent-roster.updated': { role: 'reviewer' } });
  await advance(400);
  expect(reads).toBe(1);
  await act(async () => {
    finish();
    await running;
  });
  await advance(400);
}

it('reads the roster after an action when an update arrived during it', async () => {
  await updateDuring(async () => {});
  expect(reads).toBe(2);
});

it('does the same after a failed action, and keeps its error', async () => {
  await updateDuring(async () => {
    throw new Error('refused');
  });
  expect(reads).toBe(2);
  expect(state.error).toBe('refused');
});

it('does not read twice when the action itself refreshed', async () => {
  await updateDuring(() => state.refresh());
  expect(reads).toBe(2);
});
