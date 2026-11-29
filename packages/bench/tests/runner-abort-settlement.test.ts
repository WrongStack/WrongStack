import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { WIN32_TREE_KILL_BUDGET_MS } from '@wrongstack/core/utils/tree-kill';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runWstack } from '../src/runner.js';

const spawn = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:child_process')>()),
  spawn,
}));

beforeEach(() => {
  spawn.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  spawn.mockReset();
});

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    pid: 123,
    exitCode: null as number | null,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
  });
}

function fakeKiller() {
  return Object.assign(new EventEmitter(), { unref: vi.fn() });
}

function runOptions(signal?: AbortSignal) {
  return {
    nodeBin: process.execPath,
    wstackEntry: 'fixture.cjs',
    workdir: process.cwd(),
    homeDir: process.cwd(),
    cell: { label: 'fixture', provider: 'test', model: 'test' },
    prompt: 'fixture',
    timeoutMs: 600_000,
    ...(signal ? { signal } : {}),
  };
}

it('control: a normal close returns the parsed completed run', async () => {
  const child = fakeChild();
  spawn.mockReturnValueOnce(child);
  const pending = runWstack(runOptions());
  child.stdout.write(
    `${JSON.stringify({
      status: 'completed',
      finalText: 'ok',
      usage: { iterations: 1 },
    })}\n`,
  );
  child.exitCode = 0;
  child.emit('close', 0);
  await expect(pending).resolves.toMatchObject({ status: 'completed', finalText: 'ok' });
});

it('settles an aborted run after bounded cleanup when a descendant holds the pipes', async () => {
  vi.useFakeTimers();
  vi.spyOn(process, 'platform', 'get').mockReturnValue('win32');
  const child = fakeChild();
  const killer = fakeKiller();
  spawn.mockReturnValueOnce(child).mockReturnValueOnce(killer);
  const controller = new AbortController();
  let settled = false;
  const pending = runWstack(runOptions(controller.signal)).then((value) => {
    settled = true;
    return value;
  });

  controller.abort();
  expect(spawn).toHaveBeenCalledTimes(2);
  expect(spawn.mock.calls[1]?.[0]).toBe('taskkill');
  // The direct child exits, but a surviving descendant keeps stdout/stderr
  // open, so no `close` event arrives. The harness must still settle.
  child.exitCode = 1;
  killer.emit('close', 0);
  await vi.advanceTimersByTimeAsync(WIN32_TREE_KILL_BUDGET_MS + 1_000);

  expect(settled).toBe(true);
  await expect(pending).resolves.toMatchObject({ status: 'aborted', exitCode: 1 });
  expect(child.stdout.destroyed && child.stderr.destroyed).toBe(true);
});
