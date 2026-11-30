/**
 * `goal.clear` wipes a Goal's board (`graph = null`) but used to leave its
 * handler registered. The router counts a graph-less entry as a live Goal, so
 * clearing eight Goals refused every further start with "Eight Goals are
 * already active" until the server restarted.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PhaseGraphBuilder, PhaseStore } from '@wrongstack/goal';
import { afterEach, expect, it, vi } from 'vitest';
import { GoalWebSocketHandler } from '../src/server/goal-ws-handler.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

it('does not count cleared Goals against the eight live-Goal limit', async () => {
  const storeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-clear-slot-'));
  cleanups.push(() => fs.rm(storeDir, { recursive: true, force: true }));
  const store = new PhaseStore({ baseDir: storeDir });
  for (let i = 0; i < 8; i++) {
    const graph = await new PhaseGraphBuilder({
      title: `Saved ${i}`,
      phases: [{ name: 'Build', taskTemplates: [{ title: 'Task' }] }] as never,
    }).build();
    graph.id = `saved-${i}`;
    graph.runState = 'stopped';
    await store.save(graph);
  }
  // Another host owns the repository lease, so the final start is refused for
  // that reason — not for the slot limit — and never touches git.
  const releaseLegacy = await store.acquireRunLease('cli:other');
  cleanups.push(releaseLegacy);
  const handler = new GoalWebSocketHandler(
    {} as never,
    { cwd: storeDir, session: { id: 'session-1' } } as never,
    { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never,
    storeDir,
    undefined,
    undefined,
    undefined,
    (() => ({})) as never,
  );
  cleanups.push(async () => handler.dispose());
  const send = vi.fn();
  const ws = { readyState: 1, on: vi.fn(), send } as never;
  handler.addClient(ws);

  for (let i = 0; i < 8; i++) {
    await handler.handleMessage(ws, { type: 'goal.clear', payload: { goalId: `saved-${i}` } });
  }
  expect((handler as unknown as { goals: Map<string, unknown> }).goals.size).toBe(0);
  const frames = () =>
    send.mock.calls.map(
      ([frame]) => JSON.parse(String(frame)) as { type: string; payload: { message?: string } },
    );
  expect(frames().filter((frame) => frame.type === 'goal.cleared')).toHaveLength(8);

  await handler.handleMessage(ws, {
    type: 'goal.start',
    payload: { goalId: 'fresh', goal: 'Build it' },
  });
  const errors = frames().filter((frame) => frame.type === 'goal.error');
  expect(errors).toHaveLength(1);
  expect(errors[0]?.payload.message).toContain('cli:other');
});
