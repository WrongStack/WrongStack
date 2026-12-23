import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import {
  runProjectSuccessor,
  scheduleProjectSuccessor,
} from '../src/services/project-successor.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

describe('project successor', () => {
  let child: EventEmitter;
  const argv = process.argv;
  let destroy: MockInstance;

  beforeEach(() => {
    destroy = vi.spyOn(process.stdin, 'destroy').mockReturnValue(process.stdin);
    child = new EventEmitter();
    vi.mocked(spawn)
      .mockReset()
      .mockReturnValue(child as never);
  });
  afterEach(() => {
    process.argv = argv;
    vi.restoreAllMocks();
  });

  const started = () => vi.waitFor(() => expect(spawn).toHaveBeenCalledOnce());

  it('starts nothing when no project was chosen', async () => {
    await expect(runProjectSuccessor()).resolves.toBeUndefined();
    expect(spawn).not.toHaveBeenCalled();
    expect(destroy).not.toHaveBeenCalled();
  });

  it('gives the terminal to a new process in the project and waits for it', async () => {
    scheduleProjectSuccessor({ root: '/tmp/other', name: 'other' });
    const listeners = process.listenerCount('SIGINT');
    let settled = false;
    const run = runProjectSuccessor().finally(() => {
      settled = true;
    });
    await started();
    const [exe, args, options] = vi.mocked(spawn).mock.calls[0]!;
    expect(exe).toBe(process.execPath);
    expect(args).toEqual(expect.arrayContaining(['--tui', '--no-interactive']));
    expect(args).not.toContain('--from-agora');
    expect(options).toMatchObject({ cwd: '/tmp/other', stdio: 'inherit' });
    expect(settled).toBe(false);
    // The keyboard is released before the new process could miss a key.
    expect(destroy.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(spawn).mock.invocationCallOrder[0]!,
    );

    child.emit('exit', 3, null);
    await expect(run).resolves.toBe(3);
    expect(process.listenerCount('SIGINT')).toBe(listeners);
    await expect(runProjectSuccessor()).resolves.toBeUndefined();
  });

  it('stays an Agora host when this process was one', async () => {
    process.argv = [...argv, '--from-agora'];
    scheduleProjectSuccessor({ root: '/tmp/other', name: 'other' });
    const run = runProjectSuccessor();
    await started();
    expect(vi.mocked(spawn).mock.calls[0]![1]).toContain('--from-agora');
    child.emit('exit', 0, null);
    await expect(run).resolves.toBe(0);
  });

  it('reports a project that cannot be opened', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    scheduleProjectSuccessor({ root: '/tmp/gone', name: 'gone' });
    const run = runProjectSuccessor();
    await started();
    child.emit('error', new Error('ENOENT'));
    await expect(run).resolves.toBe(1);
    expect(write).toHaveBeenCalledWith(expect.stringContaining('Could not open gone: ENOENT'));
  });
});
