import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildAgentArgs, resolveWstackCommand, STDIN_PROMPT } from '../src/agent/argv.js';
import { ChildAgentRunner } from '../src/agent/child-runner.js';
import { checkEnv } from '../src/engine/nodes/basic.js';
import { acquireLease, isProcessAlive, waitForLease } from '../src/locks/pid-lease.js';
import type { AgentRequest } from '../src/ports.js';
import { isKillablePid, killTree } from '../src/shell/process-control.js';
import { FileShellRunner, shellPlan } from '../src/shell/shell-runner.js';
import { gitTreeFingerprint } from '../src/shell/tree-fingerprint.js';

const FIXTURE = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'fixtures',
  'fake-wstack.mjs',
);
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'loom-proc-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function request(overrides: Partial<AgentRequest> = {}): AgentRequest {
  return {
    runId: 'lr_20261205000000_abcdef',
    node: 'n',
    attempt: 1,
    cwd: dir,
    prompt: 'Do the thing.\nWith "quotes" and a long tail.',
    systemAppend: 'Be brief.',
    tools: ['read', 'grep'],
    allowSubagents: false,
    files: {
      output: path.join(dir, 'n.1.out.jsonl'),
      system: path.join(dir, 'n.1.system.md'),
      schema: path.join(dir, 'n.1.schema.json'),
    },
    signal: new AbortController().signal,
    ...overrides,
  };
}

const runner = (mode: string) =>
  new ChildAgentRunner(
    { command: process.execPath, prefix: [FIXTURE] },
    { ...process.env, FAKE_WSTACK_MODE: mode },
  );

describe('argv', () => {
  it('builds headless flags', () => {
    const args = buildAgentArgs(
      request({
        provider: 'p',
        model: 'm',
        allowedTools: ['bash'],
        maxCostUsd: 0.5,
        maxIterations: 9,
        resumeSessionId: 's',
      }),
      true,
      true,
    );
    expect(args.slice(0, 2)).toEqual(['--prompt', STDIN_PROMPT]);
    for (const pair of [
      ['--provider', 'p'],
      ['--model', 'm'],
      ['--only-tools', 'read,grep'],
      ['--allowed-tools', 'bash'],
      ['--max-budget-usd', '0.5'],
      ['--max-iterations', '9'],
      ['--max-spawns', '0'],
      ['--resume', 's'],
      ['--output-format', 'stream-json'],
    ]) {
      const i = args.indexOf(pair[0] as string);
      expect(args[i + 1], pair[0]).toBe(pair[1]);
    }
    expect(args).toContain('--append-system-prompt-file');
    expect(args).toContain('--json-schema');
    const bare = buildAgentArgs(request({ tools: [], allowSubagents: true }), false, false);
    expect(bare[bare.indexOf('--only-tools') + 1]).toBe('none');
    expect(bare).not.toContain('--max-spawns');
    expect(bare).not.toContain('--json-schema');
  });

  it('locates wstack', () => {
    expect(resolveWstackCommand({ WRONGSTACK_LOOM_WSTACK: '/x/cli.js' }, '/bin/bun', [])).toEqual({
      command: '/bin/bun',
      prefix: ['/x/cli.js'],
    });
    expect(
      resolveWstackCommand({ WRONGSTACK_LOOM_WSTACK: 'C:/w/wstack.exe' }, '/bin/bun', []),
    ).toEqual({ command: 'C:/w/wstack.exe', prefix: [] });
    expect(resolveWstackCommand({}, 'C:/bin/wstack.exe', [])).toEqual({
      command: 'C:/bin/wstack.exe',
      prefix: [],
    });
    expect(
      resolveWstackCommand({}, '/bin/node', ['/bin/node', '/repo/packages/cli/dist/index.js']),
    ).toEqual({
      command: '/bin/node',
      prefix: ['/repo/packages/cli/dist/index.js'],
    });
    expect(resolveWstackCommand({}, '/bin/node', ['/bin/node', '/x/vitest.mjs'])).toEqual({
      command: 'wstack',
      prefix: [],
    });
  });
});

describe('child agent runner', () => {
  it('runs a child, pipes the prompt on stdin and parses the result', async () => {
    const pids: number[] = [];
    const sessions: string[] = [];
    const events: Record<string, unknown>[] = [];
    const result = await runner('ok').run(
      request({
        outputSchema: { type: 'object' },
        onSpawn: (pid) => void pids.push(pid),
        onSession: (id) => void sessions.push(id),
        onEvent: (e) => void events.push(e),
      }),
    );
    expect(result.status).toBe('done');
    expect(result.structuredOutput).toEqual({ verdict: 'pass' });
    expect(result.usage).toEqual({
      costUsd: 0.002,
      inputTokens: 10,
      outputTokens: 5,
      iterations: 1,
      elapsedMs: 12,
    });
    const echoed = JSON.parse(result.finalText) as { argv: string[]; stdin: string };
    expect(echoed.stdin).toBe('Do the thing.\nWith "quotes" and a long tail.');
    expect(echoed.argv).toContain('--append-system-prompt-file');
    expect(pids).toHaveLength(1);
    expect(sessions).toEqual(['2026-12-05/sess_FAKE']);
    expect(events.map((e) => e['type'])).toEqual(['init', 'assistant', 'result']);
    expect(await runner('ok').collect(path.join(dir, 'n.1.out.jsonl'))).toMatchObject({
      status: 'done',
    });
    expect(await runner('ok').sessionIdFrom(path.join(dir, 'n.1.out.jsonl'))).toBe(
      '2026-12-05/sess_FAKE',
    );
  });

  it('reports failures, crashes, timeouts and cancellation', async () => {
    expect(await runner('fail').run(request())).toMatchObject({
      status: 'error',
      error: 'model refused',
    });
    const crash = await runner('crash').run(request());
    expect(crash.status).toBe('error');
    expect(crash.error).toMatch(/exited with code 3 without a result:\nboom/);
    expect(crash.sessionId).toBe('2026-12-05/sess_FAKE');
    expect(await runner('hang').run(request({ timeoutMs: 1500 }))).toMatchObject({
      status: 'timeout',
    });
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 1500);
    expect(await runner('hang').run(request({ signal: ac.signal }))).toMatchObject({
      status: 'cancelled',
    });
    const missing = new ChildAgentRunner({ command: path.join(dir, 'no-such-wstack'), prefix: [] });
    expect(await missing.run(request())).toMatchObject({ status: 'error' });
    expect(await missing.collect(path.join(dir, 'none.jsonl'))).toBeNull();
  }, 30_000);
});

describe('shell runner', () => {
  it('runs a command in the platform shell and captures output and exit code', async () => {
    const shell = new FileShellRunner();
    const ok = await shell.run({
      command: 'echo loom-ok',
      cwd: dir,
      env: { ...process.env } as Record<string, string>,
      outputFile: path.join(dir, 'a.log'),
      signal: new AbortController().signal,
    });
    expect(ok.exitCode).toBe(0);
    expect(ok.log).toContain('loom-ok');
    const bad = await shell.run({
      command: 'exit 3',
      cwd: dir,
      env: { ...process.env } as Record<string, string>,
      outputFile: path.join(dir, 'b.log'),
      signal: new AbortController().signal,
    });
    expect(bad.exitCode).toBe(3);
  }, 30_000);

  it('plans per platform', () => {
    const plan = shellPlan('echo x', { WRONGSTACK_SHELL: 'cmd' });
    if (process.platform === 'win32') expect(plan.args).toEqual(['/d', '/s', '/c', 'echo x']);
    else expect(plan).toEqual({ bin: '/bin/bash', args: ['-c', 'echo x'] });
  });
});

describe('leases', () => {
  it('excludes a second live owner and reclaims a dead one', async () => {
    const file = path.join(dir, '.lock');
    const release = await acquireLease(file, 'a');
    await expect(acquireLease(file, 'b')).rejects.toThrow(/held by a/);
    await release();
    await acquireLease(file, 'dead', { pid: 999_999_9, isAlive: () => false });
    const mine = await acquireLease(file, 'c', { isAlive: () => false });
    await mine();
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(isProcessAlive(-1)).toBe(false);
  });

  it('never clears a live reclaimer’s mutex by age alone, only a dead owner’s', async () => {
    const file = path.join(dir, '.reclaim.lock');
    const mutex = `${file}.reclaim`;
    const old = new Date(Date.now() - 60_000);
    await acquireLease(file, 'dead', { pid: 999_999_9, isAlive: () => false });
    // A live reclaimer stalled in its critical section for longer than the grace window.
    writeFileSync(mutex, JSON.stringify({ pid: process.pid, token: 'live' }));
    utimesSync(mutex, old, old);
    await expect(acquireLease(file, 'c', { isAlive: () => false })).rejects.toThrow(
      /being reclaimed/,
    );
    expect(existsSync(mutex)).toBe(true);
    expect(JSON.parse(readFileSync(mutex, 'utf8')).token).toBe('live');
    // Its owner has died: the next acquirer clears the mutex and can then reclaim the lease.
    writeFileSync(mutex, JSON.stringify({ pid: 999_999_9, token: 'dead' }));
    await expect(acquireLease(file, 'c', { isAlive: () => false })).rejects.toThrow(
      /being reclaimed/,
    );
    expect(existsSync(mutex)).toBe(false);
    const mine = await acquireLease(file, 'c', { isAlive: () => false });
    expect(existsSync(mutex)).toBe(false);
    await mine();
  });

  it('waits for a lease and gives up when cancelled', async () => {
    const file = path.join(dir, '.wait.lock');
    const held = await acquireLease(file, 'holder');
    const notices: string[] = [];
    setTimeout(() => void held(), 50);
    const got = await waitForLease(file, 'waiter', undefined, {
      pollMs: 10,
      onWait: (h) => notices.push(h),
    });
    expect(notices[0]).toMatch(/holder/);
    const ac = new AbortController();
    ac.abort();
    await expect(waitForLease(file, 'late', ac.signal, { pollMs: 10 })).rejects.toThrow(
      /Cancelled/,
    );
    await got();
  });
});

describe('tree fingerprint', () => {
  it('is stable outside a git repository', async () => {
    expect(await gitTreeFingerprint(dir)).toBe(await gitTreeFingerprint(dir));
  });
});

describe('killTree pid guard', () => {
  it('never signals PID 0/1, the engine itself or its parent', async () => {
    for (const pid of [0, 1, -5, 1.5, process.pid, process.ppid]) {
      expect(isKillablePid(pid)).toBe(false);
      await killTree(pid);
    }
    expect(isProcessAlive(process.pid)).toBe(true);
    expect(isKillablePid(process.pid + 100_000)).toBe(true);
  });
});

describe('check node environment', () => {
  const SECRET = 'LOOM_TEST_OPENAI_API_KEY';
  beforeEach(() => {
    process.env[SECRET] = 'sk-should-not-leak';
  });
  afterEach(() => {
    delete process.env[SECRET];
  });

  it('never hands the raw process environment to a check without env:', () => {
    const env = checkEnv({}, undefined);
    expect(env[SECRET]).toBeUndefined();
    expect(Object.keys(env).every((k) => BASE_ENV_NAMES.has(k))).toBe(true);
  });

  it('uses the host base environment when one is supplied', () => {
    const env = checkEnv({}, () => ({ PATH: '/bin', ONLY_FROM_HOST: '1' }));
    expect(env).toEqual({ PATH: '/bin', ONLY_FROM_HOST: '1' });
  });

  it('passes names listed in env: (an explicit, trust-visible opt-in)', () => {
    const env = checkEnv({ env: [SECRET] }, () => ({}));
    expect(env[SECRET]).toBe('sk-should-not-leak');
  });
});

const BASE_ENV_NAMES = new Set([
  'PATH',
  'Path',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'SystemRoot',
  'TEMP',
  'TMP',
  'ComSpec',
  'APPDATA',
  'LOCALAPPDATA',
]);

describe('lease reclaim (F3022)', () => {
  it('lets only one of two acquirers reclaim the same dead lease', async () => {
    const { promises: fsp } = await import('node:fs');
    const file = path.join(dir, '.race.lock');
    await fsp.writeFile(file, JSON.stringify({ ownerId: 'crashed', pid: 999_999, acquiredAt: 1 }));
    const isAlive = (pid: number) => pid !== 999_999;
    const realUnlink = fsp.unlink;
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    let calls = 0;
    // Hold the first reclaimer just before it deletes the stale lease.
    fsp.unlink = (async (p: Parameters<typeof realUnlink>[0]) => {
      calls += 1;
      if (calls === 1) await gate;
      return realUnlink(p);
    }) as typeof realUnlink;
    try {
      const results: string[] = [];
      const first = acquireLease(file, 'B', { pid: 20, isAlive }).then(
        () => results.push('B'),
        () => results.push('B-busy'),
      );
      while (calls < 1) await new Promise((resolve) => setImmediate(resolve));
      await acquireLease(file, 'A', { pid: 10, isAlive }).then(
        () => results.push('A'),
        () => results.push('A-busy'),
      );
      openGate();
      await first;
      expect(results.filter((r) => r === 'A' || r === 'B')).toHaveLength(1);
    } finally {
      fsp.unlink = realUnlink;
    }
  });
});

describe('shell abort before spawn (F3023)', () => {
  it('does not start the command when the run was cancelled while preparing', async () => {
    const { writeFileSync } = await import('node:fs');
    const script = path.join(dir, 'exit7.js');
    writeFileSync(script, 'process.exit(7)');
    const ac = new AbortController();
    let spawned = 0;
    const runner = new FileShellRunner(() => {
      ac.abort();
      return { bin: process.execPath, args: [script] };
    });
    const result = await runner.run({
      command: 'x',
      cwd: dir,
      env: {},
      outputFile: path.join(dir, 'abort', 'check.log'),
      signal: ac.signal,
      onSpawn: async () => {
        spawned += 1;
      },
    });
    expect(spawned).toBe(0);
    expect(result.cancelled).toBe(true);
    expect(result.exitCode).toBeNull();
  });
});

describe('agent abort before spawn (F3037)', () => {
  it('does not start the agent child when the run was cancelled while preparing', async () => {
    const { promises: fsp, writeFileSync } = await import('node:fs');
    const script = path.join(dir, 'fake-wstack.js');
    writeFileSync(
      script,
      "process.stdout.write(JSON.stringify({type:'result',status:'done',finalText:'paid'})+String.fromCharCode(10));",
    );
    const ac = new AbortController();
    let spawned = 0;
    const realWrite = fsp.writeFile;
    fsp.writeFile = (async (...args: Parameters<typeof realWrite>) => {
      await realWrite(...args);
      if (String(args[0]).endsWith('.prompt.md')) ac.abort();
    }) as typeof realWrite;
    try {
      const out = path.join(dir, 'agent', 'out.jsonl');
      const result = await new ChildAgentRunner(
        { command: process.execPath, prefix: [script] },
        process.env,
      ).run({
        runId: 'r',
        node: 'n',
        attempt: 1,
        cwd: dir,
        prompt: 'do it',
        systemAppend: '',
        allowSubagents: false,
        files: { output: out, system: `${out}.sys`, schema: `${out}.schema` },
        signal: ac.signal,
        onSpawn: () => {
          spawned += 1;
        },
      });
      expect(spawned).toBe(0);
      expect(result.status).toBe('cancelled');
    } finally {
      fsp.writeFile = realWrite;
    }
  });
});
