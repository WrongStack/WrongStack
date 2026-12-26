import { describe, expect, it } from 'vitest';
import { runRunnerCommand, sanitizeRunnerPath, withinProject } from '../src/runtime/index.js';
import { resolveNodeBin } from '../src/runtime/local-bin.js';

describe('plugin-sdk edge cases', () => {
  it('rejects NUL bytes and >4096 UTF-8 byte paths in withinProjectPath', () => {
    expect(withinProject('src/a.ts\0../outside')).toBe(false);
    expect(sanitizeRunnerPath('é'.repeat(2500), { projectRoot: process.cwd() })).toBeNull();
  });

  it('resolves spawnError instead of rejecting on sync execFile throw', async () => {
    const res = await runRunnerCommand(['echo\0bad'], {
      cwd: '.',
      timeoutMs: 1000,
      signal: new AbortController().signal,
    });
    expect(res.spawnError).toBe(true);
  });

  it('ignores NaN timeoutMs instead of clamping to 1ms', async () => {
    const res = await runRunnerCommand(
      [process.execPath, '-e', 'setTimeout(() => console.log(1), 80)'],
      { cwd: process.cwd(), timeoutMs: Number.NaN },
    );
    expect(res.timedOut).toBe(false);
    // A budget that is used up is a limit, not the absence of one.
    const spent = await runRunnerCommand(
      [process.execPath, '-e', 'setTimeout(() => console.log(1), 20_000)'],
      { cwd: process.cwd(), timeoutMs: 0 },
    );
    expect(spent.timedOut).toBe(true);
  });

  it('falls back to first bin entry for prototype keys in resolveNodeBin', () => {
    expect(resolveNodeBin('typescript', 'toString', process.cwd())).not.toBeNull();
  });
});
