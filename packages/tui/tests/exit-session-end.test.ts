import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeExecutionCleanup } from '../../cli/src/execution-cleanup.js';
import { createExitOrchestrator } from '../src/run-tui-exits.js';

vi.mock('../src/run-tui-session.js', () => ({
  setupTuiSession: () => ({ register: async () => undefined, unregister: () => undefined }),
}));

const usage = { input: 10, output: 2 };
let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'wstack-tui-end-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** Leave the TUI with `leave`, let the host clean up, and read what is on disk. */
async function exitWith(leave: (exits: ReturnType<typeof createExitOrchestrator>) => void) {
  const store = new DefaultSessionStore({ dir });
  const session = await store.create({ id: 'sess_exit', model: 'm', provider: 'p' });
  await session.append({ type: 'user_input', ts: new Date().toISOString(), content: 'hello' });
  const events = new EventBus();
  const agent = { ctx: { session, meta: {}, agentId: 'leader' } };
  const exits = createExitOrchestrator({
    opts: { projectRoot: dir, events, agent, tokenCounter: { total: () => usage } } as never,
    stdout: { write: vi.fn() } as never,
    inkStdin: new EventEmitter() as never,
    lifecycle: { release: vi.fn(), reset: vi.fn() } as never,
    stopTitle: vi.fn(),
    restoreTrace: vi.fn(),
  });
  const left = new Promise<number>((resolve) => exits.attachResolve(resolve));
  leave(exits);
  const code = await left;
  const file = session.transcriptPath!;
  // What is left when the process is gone before the host cleans up.
  const atExit = await readFile(file, 'utf8');
  const summaryFile = file.replace(/\.jsonl$/, '.summary.json');
  const summaryAtExit = await readFile(summaryFile, 'utf8').catch(() => undefined);

  await finalizeExecutionCleanup({
    offStorageObservability: vi.fn(),
    fleetStatusLine: null,
    stats: { render: vi.fn() },
    renderer: {},
    mcpRegistry: { stopAll: async () => undefined },
    agent,
    session,
    tokenCounter: { total: () => usage },
    events,
    // A review that finishes after the session ended files its result there.
    chimeraWork: {
      drainAndClose: () =>
        session.append({
          type: 'user_input',
          ts: new Date().toISOString(),
          content: 'late review',
        }),
    },
    reader: { close: async () => undefined },
  } as never);

  const written = (await readFile(file, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { type: string; usage?: unknown; content?: unknown });
  const summary = JSON.parse(await readFile(summaryFile, 'utf8'));
  const index = await readFile(join(dir, '_index.jsonl'), 'utf8');
  return { code, session, file, atExit, summaryAtExit, written, summary, index };
}

describe('leaving the TUI', () => {
  it.each([
    [
      'the user exits',
      0,
      false,
      (exits: ReturnType<typeof createExitOrchestrator>) => exits.settle(0),
    ],
    [
      'the terminal is closed',
      143,
      true,
      () => {
        // Only the listener of the TUI: the test runner has its own.
        const listener = process.listeners('SIGTERM').at(-1)!;
        listener('SIGTERM');
      },
    ],
  ])('keeps the end of the session when %s', async (_how, expected, signal, leave) => {
    const { code, session, file, atExit, summaryAtExit, written, summary, index } =
      await exitWith(leave);
    expect(code).toBe(expected);
    expect(written.filter((event) => event.type === 'session_end')).toEqual([
      expect.objectContaining({ usage }),
    ]);
    if (signal) {
      expect(atExit).toContain('"session_end"');
      expect(summaryAtExit).toBeDefined();
    } else {
      expect(written.at(-1)).toMatchObject({ content: 'late review' });
    }
    expect(summary).toMatchObject({ id: 'sess_exit' });
    expect(index).toContain('sess_exit');
    // The host closed it: nothing is added any more.
    await session.append({ type: 'user_input', ts: new Date().toISOString(), content: 'x' });
    expect(await readFile(file, 'utf8')).not.toContain('"content":"x"');
  });
});
