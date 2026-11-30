/**
 * A per-Goal `goal.start` that ends without a board (here: the run lease is
 * held by another owner) must not stay registered. The router counts a
 * graph-less entry as a live Goal, so eight refused starts used to lock out
 * every further Goal with "Eight Goals are already active" until restart.
 */
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PhaseStore } from '@wrongstack/goal';
import { afterEach, expect, it, vi } from 'vitest';
import { GoalWebSocketHandler } from '../src/server/goal-ws-handler.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

it('does not count refused starts against the eight live-Goal limit', async () => {
  const storeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-route-slot-'));
  cleanups.push(() => fs.rm(storeDir, { recursive: true, force: true }));
  // Another host owns the legacy repository lease, so every isolated start is refused.
  const releaseLegacy = await new PhaseStore({ baseDir: storeDir }).acquireRunLease('cli:other');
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

  for (let i = 0; i < 9; i++) {
    await handler.handleMessage(ws, {
      type: 'goal.start',
      payload: { goalId: `goal-${i}`, goal: 'Build it' },
    });
  }

  expect((handler as unknown as { goals: Map<string, unknown> }).goals.size).toBe(0);
  const errors = send.mock.calls
    .map(([frame]) => JSON.parse(String(frame)) as { type: string; payload: { message: string } })
    .filter((frame) => frame.type === 'goal.error');
  // Every start, including the ninth, answers with the lease owner, not the slot limit.
  expect(errors).toHaveLength(9);
  for (const error of errors) expect(error.payload.message).toContain('cli:other');
});
