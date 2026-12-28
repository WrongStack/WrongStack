import * as fs from 'node:fs/promises';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChildAgentRunner } from '../src/agent/child-runner.js';
import { isProcessAlive } from '../src/locks/pid-lease.js';
import type { AgentRequest, ShellRequest } from '../src/ports.js';
import { FetchHttpClient } from '../src/shell/http-client.js';
import { FileShellRunner } from '../src/shell/shell-runner.js';
import { globToRegExp } from '../src/triggers/watch.js';

let dir: string;
let script: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'loom-spawn-'));
  script = path.join(dir, 'sleeper.mjs');
  await fs.writeFile(script, 'setTimeout(() => {}, 60_000);');
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

describe('a child whose start could not be recorded', () => {
  // The node fails and gives up the project write lock: nothing it started may go on editing.
  const refusing = (seen: { pid: number }) => (pid: number) => {
    seen.pid = pid;
    throw new Error('journal write failed');
  };

  it('is stopped before a check node fails', async () => {
    const seen = { pid: 0 };
    const run = new FileShellRunner(() => ({ bin: process.execPath, args: [script] })).run({
      command: 'x',
      cwd: dir,
      env: process.env,
      outputFile: path.join(dir, 'check.log'),
      signal: new AbortController().signal,
      onSpawn: refusing(seen),
    } as ShellRequest);
    await expect(run).rejects.toThrow('journal write failed');
    expect(seen.pid).toBeGreaterThan(0);
    expect(isProcessAlive(seen.pid)).toBe(false);
  });

  it('is stopped before an agent node fails', async () => {
    const seen = { pid: 0 };
    const run = new ChildAgentRunner({ command: process.execPath, prefix: [script] }).run({
      prompt: 'p',
      systemAppend: '',
      cwd: dir,
      runId: 'r',
      node: 'n',
      attempt: 1,
      files: {
        output: path.join(dir, 'agent.out'),
        system: path.join(dir, 'system'),
        schema: path.join(dir, 'schema'),
      },
      signal: new AbortController().signal,
      onSpawn: refusing(seen),
    } as unknown as AgentRequest);
    await expect(run).rejects.toThrow('journal write failed');
    expect(seen.pid).toBeGreaterThan(0);
    expect(isProcessAlive(seen.pid)).toBe(false);
  });
});

describe('an http response whose body stops arriving', () => {
  it('reports the timeout and the cancel like a request without an answer', async () => {
    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.write('part');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const get = (signal: AbortSignal, timeoutMs: number) =>
      new FetchHttpClient(async () => {}).request({
        url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
        method: 'GET',
        headers: {},
        timeoutMs,
        signal,
        allowPrivate: true,
      });
    try {
      await expect(get(new AbortController().signal, 200)).rejects.toMatchObject({
        kind: 'node-failed',
        message: 'HTTP request timed out after 200 ms',
      });
      const user = new AbortController();
      server.once('request', () => setTimeout(() => user.abort(), 50));
      await expect(get(user.signal, 20_000)).rejects.toMatchObject({ kind: 'cancelled' });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  });
});

describe('watch globs', () => {
  it.each([
    ['src/**/index.ts', 'src/index.ts', true],
    ['src/**/index.ts', 'src/a/b/index.ts', true],
    ['src/**/index.ts', 'src/my-index.ts', false],
    ['**/test.ts', 'test.ts', true],
    ['**/test.ts', 'a/test.ts', true],
    ['**/test.ts', 'src/mytest.ts', false],
    ['src/**', 'src/a/b.ts', true],
    ['**/*.ts', 'src/a.ts', true],
    ['src**', 'src/a.ts', true],
  ])('%s on %s: %s', (glob, file, expected) => {
    expect(globToRegExp(glob).test(file)).toBe(expected);
  });
});
