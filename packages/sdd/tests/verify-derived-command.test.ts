import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TaskNode, TaskResult, Tool } from '@wrongstack/contracts/types';
import type { AgentFactory } from '@wrongstack/coordination';
import { ToolRegistry } from '@wrongstack/core/registry';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAgentCommandRunner, type SddCommandRunner } from '../src/agent-command-runner.js';
import {
  makeAcceptanceCriteriaVerifier,
  makeCommandVerifier,
  makeCompositeVerifier,
} from '../src/verify-task.js';

let cwd: string;
beforeEach(() => {
  cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-derived-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(cwd, { recursive: true, force: true });
});

const COMMAND = 'node -e 0';
const info = (metadata: Record<string, unknown> = { verificationCommandSource: 'acceptance' }) => ({
  task: {
    id: 't',
    title: 'Task',
    type: 'feature',
    description: 'x\n\n**Acceptance Criteria:**\n- works',
    metadata: { verificationCommand: COMMAND, ...metadata },
  } as unknown as TaskNode,
  result: { status: 'success', result: 'done' } as unknown as TaskResult,
  cwd,
});
const outcome = (value: Awaited<ReturnType<SddCommandRunner>>) => vi.fn(async () => value);

describe('a command that came from an acceptance criterion', () => {
  it('runs only through the runner that applies the permissions of the worker', async () => {
    const run = outcome({ kind: 'exit', code: 0, timedOut: false });
    expect(await makeCommandVerifier({ runDerived: run })(info())).toMatchObject({
      ok: true,
      command: { passed: true },
    });
    expect(run).toHaveBeenCalledWith({ command: COMMAND, cwd, timeoutMs: 180_000 });
  });

  it('fails the task on a bad exit and on a timeout', async () => {
    const bad = makeCommandVerifier({
      runDerived: outcome({ kind: 'exit', code: 2, timedOut: false }),
    });
    expect(await bad(info())).toEqual({
      ok: false,
      reason: `verification failed (exit 2): ${COMMAND}`,
    });
    const slow = makeCommandVerifier({
      runDerived: outcome({ kind: 'exit', code: 124, timedOut: true }),
    });
    expect((await slow(info())).reason).toContain('timed out');
  });

  it('never runs, and never counts as a check, without that runner or when switched off', async () => {
    const marker = path.join(cwd, 'ran');
    const writes = {
      verificationCommandSource: 'acceptance',
      verificationCommand: `node -e "require('fs').writeFileSync('ran','')"`,
    };
    expect((await makeCommandVerifier()(info(writes))).command?.passed).toBe(false);
    expect(fs.existsSync(marker)).toBe(false);
    vi.stubEnv('WRONGSTACK_SDD_VERIFY_FROM_ACCEPTANCE', '0');
    const run = outcome({ kind: 'exit', code: 0, timedOut: false });
    expect((await makeCommandVerifier({ runDerived: run })(info(writes))).command?.passed).toBe(
      false,
    );
    expect(run).not.toHaveBeenCalled();
    // A command a person set keeps working in both cases.
    await makeCommandVerifier()(info({ ...writes, verificationCommandSource: undefined }));
    expect(fs.existsSync(marker)).toBe(true);
  });

  it('is told to the judge, and does not replace a clear verdict', async () => {
    const gate = (run: SddCommandRunner, judge: (prompt: string) => Promise<string>) =>
      makeCompositeVerifier([
        makeCommandVerifier({ runDerived: run }),
        makeAcceptanceCriteriaVerifier({ run: judge }),
      ])(info());
    const unclear = vi.fn(async (_prompt: string) => 'hm');
    const refused = await gate(outcome({ kind: 'refused', reason: 'denied by rule' }), unclear);
    expect(refused.review).toContain('denied by rule');
    expect(unclear.mock.calls[0]?.[0]).toContain('was NOT run (denied by rule)');
    const passed = await gate(outcome({ kind: 'exit', code: 0, timedOut: false }), unclear);
    expect(passed.review).toContain('exited 0');
  });
});

describe('makeAgentCommandRunner', () => {
  function worker(opts: { deny?: boolean; pending?: boolean; output?: unknown; shell?: boolean }) {
    const tools = new ToolRegistry();
    const execute = vi.fn(async () => opts.output);
    if (opts.shell !== false) {
      tools.register({
        name: 'bash',
        description: 'shell',
        inputSchema: { type: 'object', properties: {} },
        permission: 'confirm',
        mutating: true,
        execute,
      } as unknown as Tool);
    }
    const dispose = vi.fn();
    const executeBatch = vi.fn(async ([use]: Array<{ name: string; input: unknown }>) => {
      if (opts.pending) return { outputs: [{ result: { type: 'tool_confirm_pending' } }] };
      if (opts.deny) {
        return { outputs: [{ result: { type: 'tool_result', content: 'denied: rm rule' } }] };
      }
      await tools.get(use!.name)!.execute(use!.input, {} as never, {} as never);
      return { outputs: [{ result: { type: 'tool_result', content: 'ok' } }] };
    });
    const factory = vi.fn(async () => ({
      agent: { tools, toolExecutor: { executeBatch }, ctx: {} },
      events: {},
      dispose,
    })) as unknown as AgentFactory;
    return { factory, execute, dispose };
  }
  const input = () => ({ command: COMMAND, cwd, timeoutMs: 5_000 });

  it('uses the shell tool of a worker in the task folder and keeps its raw exit code', async () => {
    const w = worker({ output: { exit_code: 3, timed_out: false } });
    expect(await makeAgentCommandRunner(w.factory, 'tab-1')(input())).toEqual({
      kind: 'exit',
      code: 3,
      timedOut: false,
    });
    expect(w.factory).toHaveBeenCalledWith(
      expect.objectContaining({ cwd, role: 'executor', originSessionId: 'tab-1' }),
    );
    expect(w.execute).toHaveBeenCalledWith(
      { command: COMMAND, timeout_ms: 5_000 },
      expect.anything(),
      expect.anything(),
    );
    expect(w.dispose).toHaveBeenCalledOnce();
  });

  it('treats a missing exit code as a failure, not as success', async () => {
    const w = worker({ output: { exit_code: null, timed_out: true } });
    expect(await makeAgentCommandRunner(w.factory)(input())).toEqual({
      kind: 'exit',
      code: null,
      timedOut: true,
    });
  });

  it.each([
    ['a denied call', { deny: true }, 'rm rule'],
    ['a call that would ask', { pending: true }, 'approval'],
    ['a worker without a shell', { shell: false }, 'no shell tool'],
  ])('refuses %s', async (_name, opts, reason) => {
    const w = worker(opts);
    const result = await makeAgentCommandRunner(w.factory)(input());
    expect(result).toEqual({ kind: 'refused', reason: expect.stringContaining(reason) });
    expect(w.execute).not.toHaveBeenCalled();
    expect(w.dispose).toHaveBeenCalledOnce();
  });

  it('does not start a worker for a sentence', async () => {
    const w = worker({});
    const result = await makeAgentCommandRunner(w.factory)({
      ...input(),
      command: 'the-page opens',
    });
    expect(result.kind).toBe('refused');
    expect(w.factory).not.toHaveBeenCalled();
  });
});

it('starts a worker for a command and not for a sentence', async () => {
  fs.writeFileSync(path.join(cwd, 'check.sh'), '');
  const starts = async (command: string) => {
    const factory = vi.fn(async () => ({ agent: {} }));
    await makeAgentCommandRunner(factory as unknown as AgentFactory)({
      command,
      cwd,
      timeoutMs: 1,
    });
    return factory.mock.calls.length > 0;
  };
  for (const yes of [
    'node -v',
    'CI=1 node -v',
    'cd packages/a',
    './check.sh',
    'test -f dist/index.js',
    'test "$(wc -l < a)" = 3',
    'test ! -e tmp',
    'set -e; node -v',
    'export CI=1 && node -v',
  ]) {
    expect(await starts(yes), yes).toBe(true);
  }
  for (const no of [
    'the-page opens',
    'make sure it works',
    './missing.sh',
    "it's",
    'A=1',
    '',
    'test the login page with a wrong password',
    'set a long password and log in',
    'export the report as PDF',
  ]) {
    expect(await starts(no), no).toBe(false);
  }
  vi.stubEnv('PATH', undefined);
  expect(await starts('node -v')).toBe(false);
});

it('counts a command that was cut off as failed, not as skipped, and restores the tool', async () => {
  const tools = new ToolRegistry();
  tools.register({
    name: 'bash',
    description: 'shell',
    inputSchema: { type: 'object', properties: {} },
    permission: 'auto',
    mutating: true,
    execute: async () => {
      throw new Error('aborted');
    },
  } as unknown as Tool);
  const before = tools.get('bash')?.execute;
  const factory = (async () => ({
    agent: {
      tools,
      ctx: {},
      toolExecutor: {
        executeBatch: async () => {
          await Promise.resolve(tools.get('bash')?.execute({}, {} as never, {} as never)).catch(
            () => {},
          );
          return { outputs: [{ result: { type: 'tool_result', content: 'timed out' } }] };
        },
      },
    },
  })) as unknown as AgentFactory;
  const input = { command: COMMAND, cwd, timeoutMs: 1 };
  expect(await makeAgentCommandRunner(factory)(input)).toMatchObject({ kind: 'exit', code: null });
  expect(tools.get('bash')?.execute).toBe(before);
  // A command that cannot fail is no check.
  expect((await makeAgentCommandRunner(factory)({ ...input, command: 'true' })).kind).toBe(
    'refused',
  );
});
