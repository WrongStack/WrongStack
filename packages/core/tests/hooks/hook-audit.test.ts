import { describe, expect, it } from 'vitest';
import { HookRegistry } from '../../src/hooks/registry.js';
import { HookRunner } from '../../src/hooks/runner.js';
import { runShellHookDetailed } from '../../src/hooks/shell-executor.js';

describe('core hooks audit regressions (F111, F112, F114, F131)', () => {
  it('falls back to default timeout when in-process hook timeoutMs is NaN (F111)', async () => {
    const reg = new HookRegistry();
    reg.registerInProcess(
      'PreToolUse',
      '*',
      async () => {
        await new Promise((r) => setTimeout(r, 30));
        return { action: 'allow' };
      },
      'nan-timeout-hook',
      { timeoutMs: Number.NaN, failurePolicy: 'closed' },
    );
    const runner = new HookRunner({ registry: reg });
    const res = await runner.preToolUse('bash', {}, { cwd: '.' });
    expect(res.block).toBeFalsy();
  });

  it('settles in-process hook promptly on mid-flight AbortSignal (F112)', async () => {
    const reg = new HookRegistry();
    const ac = new AbortController();
    reg.registerInProcess('PreToolUse', '*', () => new Promise(() => {}), 'hanging-hook', {
      timeoutMs: 2000,
    });
    const runner = new HookRunner({ registry: reg });
    setTimeout(() => ac.abort(new Error('mid-flight')), 15);
    const start = Date.now();
    await runner.preToolUse('bash', {}, { cwd: '.', signal: ac.signal });
    expect(Date.now() - start).toBeLessThan(400);
  });

  it('short-circuits pre-aborted signal before spawning shell hook (F114)', async () => {
    const ac = new AbortController();
    ac.abort();
    const res = await runShellHookDetailed(
      { command: 'node -e "process.exit(0)"' },
      { event: 'PreToolUse', cwd: '/nonexistent-f114-dir-xyz-999' } as any,
      undefined,
      { signal: ac.signal },
    );
    expect(res.failure?.kind).toBe('aborted');
  });

  it('rejects relative path executables attempting basename allowlist bypass (F131)', async () => {
    const res = await runShellHookDetailed({ command: './nonexistent-dir-f131/echo hi' }, {
      event: 'PreToolUse',
      cwd: '.',
    } as any);
    expect(res.failure?.kind).toBe('rejected');
  });
});
