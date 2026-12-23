import { describe, expect, it } from 'vitest';
import { HookRegistry } from '../../src/hooks/registry.js';
import { HookRunner } from '../../src/hooks/runner.js';

const env = { cwd: '/work' };

describe('HookRunner.preToolUse carries the tool declaration', () => {
  it('passes capabilities and the mutating flag to mutators and validators', async () => {
    const reg = new HookRegistry();
    const seen: Array<Record<string, unknown>> = [];
    reg.registerInProcess('PreToolUse', '*', async (input) => {
      seen.push(input as unknown as Record<string, unknown>);
      return { action: 'allow' };
    });
    reg.registerInProcess(
      'PreToolUse',
      '*',
      async (input) => {
        seen.push(input as unknown as Record<string, unknown>);
        return { action: 'allow' };
      },
      'validator',
      { stage: 'validate' },
    );
    const runner = new HookRunner({ registry: reg });

    await runner.preToolUse('patch', { path: 'a.txt' }, env, {
      capabilities: ['fs.write'],
      mutating: true,
    });

    expect(seen).toHaveLength(2);
    for (const payload of seen) {
      expect(payload['toolCapabilities']).toEqual(['fs.write']);
      expect(payload['toolMutating']).toBe(true);
    }
  });

  it('omits both fields when the caller declares nothing', async () => {
    // A hook must be able to tell "declared read-only" from "not declared" —
    // path-guard falls back to its legacy tool-name list for the latter rather
    // than becoming a no-op against an older host.
    const reg = new HookRegistry();
    let seen: Record<string, unknown> | undefined;
    reg.registerInProcess('PreToolUse', '*', async (input) => {
      seen = input as unknown as Record<string, unknown>;
      return { action: 'allow' };
    });
    const runner = new HookRunner({ registry: reg });

    await runner.preToolUse('write', { path: 'a.txt' }, env);

    expect(seen).toBeDefined();
    expect('toolCapabilities' in (seen ?? {})).toBe(false);
    expect('toolMutating' in (seen ?? {})).toBe(false);
  });

  it('distinguishes a declared-empty capability list from an absent one', async () => {
    const reg = new HookRegistry();
    let seen: Record<string, unknown> | undefined;
    reg.registerInProcess('PreToolUse', '*', async (input) => {
      seen = input as unknown as Record<string, unknown>;
      return { action: 'allow' };
    });
    const runner = new HookRunner({ registry: reg });

    await runner.preToolUse('odd', {}, env, { capabilities: [], mutating: false });

    expect(seen?.['toolCapabilities']).toEqual([]);
    expect(seen?.['toolMutating']).toBe(false);
  });

  it('isolates pending background hooks per session and preserves background context across blocked prompts', async () => {
    const reg = new HookRegistry();
    const gates = new Map<string, () => void>();
    let activeSession = 'sess-A';

    reg.registerInProcess(
      'PostToolUse',
      'write',
      async (input) => {
        const sid = input.sessionId ?? 'unknown';
        await new Promise<void>((resolve) => {
          gates.set(sid, resolve);
        });
        return { additionalContext: `scan-${sid}` };
      },
      'scanner',
      { background: true },
    );
    reg.registerInProcess(
      'UserPromptSubmit',
      undefined,
      async (input) => {
        if (input.prompt === 'reject') {
          return { action: 'deny', reason: 'blocked prompt' };
        }
        return {};
      },
      'prompt-gate',
    );

    const runner = new HookRunner({
      registry: reg,
      sessionId: () => activeSession,
    });

    const envA = { cwd: '/work', session: { id: 'sess-A' } };
    const envB = { cwd: '/work', session: { id: 'sess-B' } };
    const envC = { cwd: '/work', session: { id: 'sess-C' } };

    // Start background hooks concurrently across sessions on a shared HookRunner
    await runner.postToolUse('write', {}, { content: 'ok', isError: false }, envA);
    await runner.postToolUse('write', {}, { content: 'ok', isError: false }, envB);
    await runner.postToolUse('write', {}, { content: 'ok', isError: false }, envC);

    // Also schedule via opts.sessionId() fallback and swap activeSession before completion
    activeSession = 'sess-swap-old';
    await runner.postToolUse('write', {}, { content: 'ok', isError: false }, { cwd: '/work' });
    activeSession = 'sess-swap-new';

    gates.get('sess-A')?.();
    gates.get('sess-B')?.();
    gates.get('sess-C')?.();
    gates.get('sess-swap-old')?.();
    await new Promise((r) => setTimeout(r, 15));

    // New session must not receive old session's background scan
    expect(await runner.userPromptSubmit('ok', { cwd: '/work' })).toEqual({});

    // Blocked prompt in sess-B must not discard sess-B's buffered background scan
    const blockedB = await runner.userPromptSubmit('reject', envB);
    expect(blockedB).toEqual({ block: true, reason: 'blocked prompt' });

    const allowedB = await runner.userPromptSubmit('ok', envB);
    expect(allowedB).toEqual({ additionalContext: 'scan-sess-B' });
    expect(await runner.userPromptSubmit('ok', envC)).toEqual({ additionalContext: 'scan-sess-C' });
  });
});
