import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { execCommand } from '../src/exec-command.js';

describe('bench evidence-audit regressions (F849)', () => {
  it('F849: execCommand treats timeoutMs=Infinity as no timeout and skips spawn on pre-aborted signal', async () => {
    const infRes = await execCommand({
      command: process.execPath,
      args: ['-e', 'setTimeout(() => console.log("ok"), 40)'],
      cwd: os.tmpdir(),
      timeoutMs: Number.POSITIVE_INFINITY,
      shell: false,
    });
    expect(infRes.timedOut).toBe(false);
    expect(infRes.exitCode).toBe(0);

    const ac = new AbortController();
    ac.abort();
    const abortedRes = await execCommand({
      command: 'nonexistent-binary-never-spawned',
      args: [],
      cwd: os.tmpdir(),
      timeoutMs: 5_000,
      shell: false,
      signal: ac.signal,
    });
    expect(abortedRes.exitCode).toBeNull();
    expect(abortedRes.stderr).toBe('');
  });
});
