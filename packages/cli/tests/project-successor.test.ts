import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { BOOLEAN_FLAGS, parseArgs, repeatedFlagValues } from '../src/arg-parser.js';
import { handleHelpVersionShortCircuit } from '../src/boot/short-circuit-flags.js';
import {
  carriedLaunchFlags,
  claimProjectHandover,
  RESTRICTING_FLAGS,
  reportProjectOpened,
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
    expect(args).not.toEqual(expect.arrayContaining([expect.stringContaining('--resume')]));
    expect(options).toMatchObject({
      cwd: '/tmp/other',
      stdio: ['inherit', 'inherit', 'inherit', 'ipc'],
    });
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

  it('keeps the restrictions of this launch', async () => {
    process.argv = [...argv.slice(0, 2), '--only-tools', 'read,grep', '--no-hooks', '--yolo-plus'];
    scheduleProjectSuccessor({ root: '/tmp/other', name: 'other' });
    const run = runProjectSuccessor();
    await started();
    const args = vi.mocked(spawn).mock.calls[0]![1] as string[];
    expect(args).toEqual(expect.arrayContaining(['--only-tools=read,grep', '--no-hooks']));
    expect(args).not.toContain('--yolo-plus');
    child.emit('exit', 0, null);
    await expect(run).resolves.toBe(0);
  });

  it('resumes the session the user picked in the other worktree', async () => {
    scheduleProjectSuccessor({ root: '/tmp/wt', name: 'wt', sessionId: '2026-12-10/sess_1' });
    const run = runProjectSuccessor();
    await started();
    expect(vi.mocked(spawn).mock.calls[0]![1]).toContain('--resume=2026-12-10/sess_1');
    child.emit('exit', 0, null);
    await expect(run).resolves.toBe(0);
  });

  it('opens the project a successor asks for itself, so idle processes do not pile up', async () => {
    const second = new EventEmitter();
    process.argv = [...argv.slice(0, 2), '--restricted'];
    scheduleProjectSuccessor({ root: '/tmp/b', name: 'b' });
    const run = runProjectSuccessor();
    await started();
    vi.mocked(spawn).mockReturnValue(second as never);
    child.emit('message', { type: 'something-else', root: '/tmp/x', name: 'x' });
    child.emit('message', { type: 'wrongstack:open-project', root: '/tmp/c', name: 'c' });
    expect(spawn).toHaveBeenCalledOnce();
    child.emit('exit', 0, null);
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2));
    const [, args, options] = vi.mocked(spawn).mock.calls[1]!;
    expect(options).toMatchObject({ cwd: '/tmp/c' });
    expect(args).toContain('--restricted');
    second.emit('exit', 4, null);
    await expect(run).resolves.toBe(4);
  });

  it('names the way back when the project ends before it had a screen', async () => {
    const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const from = { root: '/tmp/my app', sessionId: '2026-12-10/sess_old' };
    const open = async (news: string[], code: number) => {
      vi.mocked(spawn).mockClear();
      write.mockClear();
      child.removeAllListeners();
      scheduleProjectSuccessor({ root: '/tmp/b', name: 'b', from });
      const run = runProjectSuccessor();
      await started();
      for (const type of news) child.emit('message', { type: `wrongstack:project-${type}` });
      child.emit('exit', code, null);
      await expect(run).resolves.toBe(code);
      return write.mock.calls.join('');
    };
    const hint = await open(['starting'], 2);
    expect(hint).toContain('cd "/tmp/my app"');
    expect(hint).toContain('wstack --resume 2026-12-10/sess_old');
    expect(await open(['starting', 'opened'], 2)).toBe('');
    expect(await open(['starting'], 0)).toBe('');
    // No news at all means no working channel, not a failed start.
    expect(await open([], 130)).toBe('');
  });

  it('puts the terminal back when the project is killed with its screen up', async () => {
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    const tty = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
    Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
    const kill = async (news: string[]) => {
      vi.mocked(spawn).mockClear();
      write.mockClear();
      child.removeAllListeners();
      scheduleProjectSuccessor({ root: '/tmp/b', name: 'b' });
      const run = runProjectSuccessor();
      await started();
      for (const type of news) child.emit('message', { type: `wrongstack:project-${type}` });
      child.emit('exit', null, 'SIGTERM');
      await expect(run).resolves.toBe(143);
      return write.mock.calls.join('');
    };
    try {
      const written = await kill(['starting', 'opened']);
      // Mouse reporting, bracketed paste, the alternate screen, the cursor.
      for (const mode of ['?1003l', '?1006l', '?2004l', '?1049l', '?25h']) {
        expect(written).toContain(`\x1b[${mode}`);
      }
      expect(await kill(['starting'])).toBe('');
    } finally {
      if (tty) Object.defineProperty(process.stdout, 'isTTY', tty);
      else Reflect.deleteProperty(process.stdout, 'isTTY');
    }
  });

  it('stops waiting for a channel that something else keeps open', async () => {
    Object.assign(child, { connected: true });
    scheduleProjectSuccessor({ root: '/tmp/b', name: 'b' });
    const run = runProjectSuccessor();
    await started();
    vi.useFakeTimers();
    try {
      child.emit('exit', 5, null);
      await vi.advanceTimersByTimeAsync(1_000);
      await expect(run).resolves.toBe(5);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a request that arrives after the exit', async () => {
    const second = new EventEmitter();
    Object.assign(child, { connected: true });
    scheduleProjectSuccessor({ root: '/tmp/b', name: 'b' });
    const run = runProjectSuccessor();
    await started();
    vi.mocked(spawn).mockReturnValue(second as never);
    child.emit('exit', 0, null);
    child.emit('message', { type: 'wrongstack:open-project', root: '/tmp/c', name: 'c' });
    child.emit('disconnect');
    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2));
    second.emit('exit', 0, null);
    await expect(run).resolves.toBe(0);
  });

  describe('as a successor itself', () => {
    const send = vi.fn((_message: unknown, done: (error: Error | null) => void) => done(null));
    const disconnect = vi.fn();
    beforeEach(() => {
      send.mockClear();
      disconnect.mockClear();
      vi.stubGlobal(
        'process',
        Object.create(process, {
          send: { value: send },
          disconnect: { value: disconnect },
          connected: { value: true },
        }),
      );
      vi.stubEnv('WRONGSTACK_PROJECT_HANDOVER', '1');
    });
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      claimProjectHandover();
    });

    it('asks the first process and ends, without a process of its own', async () => {
      claimProjectHandover();
      // Tools this session starts must not take themselves for successors.
      expect(process.env['WRONGSTACK_PROJECT_HANDOVER']).toBeUndefined();
      scheduleProjectSuccessor({ root: '/tmp/c', name: 'c', sessionId: 's' });
      await expect(runProjectSuccessor()).resolves.toBeUndefined();
      expect(send.mock.lastCall![0]).toEqual({
        type: 'wrongstack:open-project',
        root: '/tmp/c',
        name: 'c',
        sessionId: 's',
      });
      expect(disconnect).toHaveBeenCalledOnce();
      expect(spawn).not.toHaveBeenCalled();
    });

    it('says that it started and that its screen is up', () => {
      reportProjectOpened();
      expect(send).not.toHaveBeenCalled();
      claimProjectHandover();
      reportProjectOpened();
      expect(send.mock.calls.map(([message]) => message)).toEqual([
        { type: 'wrongstack:project-starting' },
        { type: 'wrongstack:project-opened' },
      ]);
    });

    it('lets go of the first process when the user is done', async () => {
      claimProjectHandover();
      send.mockClear();
      await expect(runProjectSuccessor()).resolves.toBeUndefined();
      expect(send).not.toHaveBeenCalled();
      expect(disconnect).toHaveBeenCalledOnce();
    });

    it('opens the project itself when the first process is gone', async () => {
      claimProjectHandover();
      send.mockImplementationOnce((_message, done) => done(new Error('channel closed')));
      scheduleProjectSuccessor({ root: '/tmp/c', name: 'c' });
      const run = runProjectSuccessor();
      await started();
      child.emit('exit', 0, null);
      await expect(run).resolves.toBe(0);
    });

    it('does not mistake another launcher for one', async () => {
      vi.stubEnv('WRONGSTACK_PROJECT_HANDOVER', undefined);
      claimProjectHandover();
      scheduleProjectSuccessor({ root: '/tmp/c', name: 'c' });
      const run = runProjectSuccessor();
      await started();
      expect(send).not.toHaveBeenCalled();
      child.emit('exit', 0, null);
      await expect(run).resolves.toBe(0);
    });
  });

  it.each([
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as const)('reports a project that %s ended the way a shell does', async (signal, want) => {
    scheduleProjectSuccessor({ root: '/tmp/other', name: 'other' });
    const run = runProjectSuccessor();
    await started();
    child.emit('exit', null, signal);
    await expect(run).resolves.toBe(want);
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

describe('launch flags of the next project', () => {
  const carried = (...args: string[]) => parseArgs(carriedLaunchFlags(args, '/first')).flags;

  it('passes on what narrows a run, with the same meaning', () => {
    const args = [
      '--no-yolo',
      '--restricted=true',
      '--disallowedTools',
      'bash,mcp__*',
      '--strict-mcp-config',
      '--mcp-config',
      'mcp/dev.json',
      '--mcp-config={"mcpServers":{"a":{"command":"x"}}}',
    ];
    const flags = carried(...args);
    expect(flags).toMatchObject({
      'no-yolo': true,
      restricted: true,
      'disallowed-tools': 'bash,mcp__*',
      'strict-mcp-config': true,
    });
    // Relative to the first project; the next one has another folder.
    expect(repeatedFlagValues(flags, 'mcp-config')).toEqual([
      path.resolve('/first', 'mcp/dev.json'),
      '{"mcpServers":{"a":{"command":"x"}}}',
    ]);
  });

  it('leaves approvals and this session behind', () => {
    expect(
      carriedLaunchFlags(
        [
          '--yolo',
          '--allowed-tools',
          'bash',
          '--resume',
          'sess_1',
          '--goal',
          'g',
          '--no-hooks=false',
        ],
        '/first',
      ),
    ).toEqual([]);
    expect(carriedLaunchFlags(['--ask', 'q', '--', '--restricted'], '/first')).toEqual([]);
  });

  it('has a decision for every switch that turns something off', () => {
    // Not limits on what the agent may do: display, start-up, recovery and the
    // options of subcommands.
    const unrelated = [
      ...['no-banner', 'no-tui', 'no-menu', 'no-interactive', 'no-recovery', 'no-check'],
      ...['no-models-refresh', 'no-tool-coach', 'no-llm', 'no-desktop', 'no-auto-update'],
      ...['no-tools', 'no-diagnostics', 'no-browser', 'no-key', 'no-probe'],
      ...['no-open', 'no-hq', 'strict-port'],
      ...['no-vision', 'no-reasoning', 'no-streaming', 'no-json-mode'],
    ];
    const undecided = [...BOOLEAN_FLAGS].filter(
      (flag) =>
        /^(no|strict|safe|restrict)/.test(flag) &&
        !RESTRICTING_FLAGS.includes(flag) &&
        !unrelated.includes(flag),
    );
    expect(undecided).toEqual([]);
  });

  it('has a decision for every permission flag in the help', async () => {
    let output = '';
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output += String(chunk);
      return true;
    });
    try {
      expect(await handleHelpVersionShortCircuit(['--help'])).toBe(0);
    } finally {
      stdout.mockRestore();
    }
    const help = output.replace(/\u001b\[[0-9;]*m/g, '');
    const section = help.split('Tools & permissions')[1]?.split('\n\n')[0] ?? '';
    const flags = [...section.matchAll(/^ {2}(--.*?)(?: {2}|$)/gm)].flatMap((row) =>
      [...row[1]!.matchAll(/--([a-z-]+)/g)].map((flag) => flag[1]!),
    );
    expect(flags).toContain('restricted');
    // Approvals were given for the first project; skills neither widen nor narrow.
    const leftBehind = ['yolo', 'yolo-destructive', 'yolo-plus', 'allowed-tools', 'skills-dir'];
    expect(flags.filter((flag) => !leftBehind.includes(flag)).sort()).toEqual(
      RESTRICTING_FLAGS.filter((flag) => flag !== 'no-autonomy').sort(),
    );
  });
});
