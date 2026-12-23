import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { BOOLEAN_FLAGS, parseArgs, repeatedFlagValues } from '../src/arg-parser.js';
import { handleHelpVersionShortCircuit } from '../src/boot/short-circuit-flags.js';
import {
  carriedLaunchFlags,
  RESTRICTING_FLAGS,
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
      'strict-port',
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
