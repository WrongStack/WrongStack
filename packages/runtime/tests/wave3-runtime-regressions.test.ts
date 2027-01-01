import { describe, expect, it, vi } from 'vitest';
import { confirmThroughEvents } from '../src/acp-leader/acp-leader-confirm.js';
import { wireToolAuditLog } from '../src/tool-audit.js';

describe('runtime Wave 3 regressions (F966, F967)', () => {
  it('evicts failed ToolAuditLog creation promises so subsequent events recover', async () => {
    const listeners = new Map<string, Array<(e: unknown) => void>>();
    const events = {
      on: (name: string, fn: (e: unknown) => void) => {
        const arr = listeners.get(name) ?? [];
        arr.push(fn);
        listeners.set(name, arr);
        return () => {};
      },
    };
    let createCalls = 0;
    let recorded = 0;
    const wiring = wireToolAuditLog({
      events: events as never,
      getConfig: () => ({ session: { toolAudit: true } }) as never,
      getSessionsDir: () => '/tmp/w3-audit',
      scrubber: { scrub: (s: string) => s, scrubObject: (v: unknown) => v } as never,
      logger: { warn: () => {} } as never,
      createLog: async () => {
        createCalls += 1;
        if (createCalls === 1) throw new Error('transient');
        return {
          record: async () => {
            recorded += 1;
          },
          close: async () => {},
        } as never;
      },
    });
    for (const fn of listeners.get('tool.executed') ?? []) {
      fn({ sessionId: 's1', tool: 'read', ok: true, durationMs: 1 });
    }
    await wiring.settle();
    for (const fn of listeners.get('tool.executed') ?? []) {
      fn({ sessionId: 's1', tool: 'read', ok: true, durationMs: 1 });
    }
    await wiring.settle();
    await wiring.dispose();
    expect(createCalls).toBe(2);
    expect(recorded).toBe(1);
  });

  it('clamps non-finite and >32-bit timeoutMs in confirmThroughEvents', async () => {
    const spy = vi.spyOn(globalThis, 'setTimeout');
    try {
      let deadlineAt: number | undefined;
      let resolveFn: ((d: string) => void) | undefined;
      const events = {
        listenerCount: () => 1,
        emit: (name: string, payload: { deadlineAt?: number; resolve?: (d: string) => void }) => {
          if (name === 'tool.confirm_needed') {
            deadlineAt = payload.deadlineAt;
            resolveFn = payload.resolve;
          }
        },
        on: () => () => {},
      };
      const p = confirmThroughEvents({
        events: events as never,
        tool: { name: 'bash' } as never,
        toolUseId: 'tu1',
        input: { command: 'echo hi' },
        sessionId: 's1',
        signal: new AbortController().signal,
        timeoutMs: Number.POSITIVE_INFINITY,
      } as never);
      resolveFn?.('yes');
      expect(await p).toBe(true);
      expect(Number.isFinite(deadlineAt)).toBe(true);
      const lastMs = spy.mock.calls.at(-1)?.[1] as number;
      expect(Number.isFinite(lastMs) && lastMs <= 2_147_483_647).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});
