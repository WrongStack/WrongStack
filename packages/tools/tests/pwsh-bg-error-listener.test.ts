import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  spawnedChild: null as
    | (EventEmitter & {
        pid: undefined;
        unref: () => void;
        kill: () => boolean;
        stdout: EventEmitter;
        stderr: EventEmitter;
      })
    | null,
}));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return {
    ...actual,
    spawn: () => {
      const child = Object.assign(new EventEmitter(), {
        pid: undefined,
        unref: () => {},
        kill: () => false,
        stdout: new EventEmitter(),
        stderr: new EventEmitter(),
      });
      state.spawnedChild = child;
      return child as never;
    },
  };
});

import { executePwshStream } from '../src/pwsh-stream.js';

describe('pwsh background spawn error listener regression', () => {
  it('F58: attaches error listener unconditionally even when background spawn yields pid === undefined', async () => {
    const ctx = { cwd: process.cwd(), projectRoot: process.cwd(), tools: [] } as never;
    const gen = executePwshStream(
      { command: 'Write-Output 1', background: true } as never,
      ctx,
      { signal: new AbortController().signal },
    );

    await expect(gen.next()).rejects.toThrow(/failed to obtain PID/);
    expect(state.spawnedChild).not.toBeNull();
    expect(state.spawnedChild!.listenerCount('error')).toBeGreaterThanOrEqual(1);
    expect(() =>
      state.spawnedChild!.emit(
        'error',
        Object.assign(new Error('spawn pwsh ENOENT'), { code: 'ENOENT' }),
      ),
    ).not.toThrow();
  });
});
