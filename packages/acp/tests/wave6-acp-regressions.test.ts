import { describe, expect, it } from 'vitest';
import { positiveLimit } from '../src/agent/client-transport.js';
import { ACPProtocolHandler } from '../src/agent/protocol-handler.js';
import { detectAcpAgentAuth, findLocalInstallMarker } from '../src/registry/acp-auth-detect.js';
import { EnsembleRegistry } from '../src/registry/ensemble-registry.js';

describe('Wave 6 ACP regressions (F1046, F1047, F1049, F1050)', () => {
  it('F1046: acp-auth-detect guards Object.prototype keys', () => {
    expect(findLocalInstallMarker('toString')).toBeNull();
    expect(detectAcpAgentAuth('toString').status).toBe('unknown');
  });

  it('F1047: stale async list() completion does not overwrite invalidate()', async () => {
    let calls = 0;
    let resolveFirst!: (v: unknown) => void;
    const reg = new EnsembleRegistry({
      catalog: [{ id: 'test-agent', name: 'Test', command: 'test-bin', args: [] } as never],
      probeFn: async () => {
        calls++;
        if (calls === 1) {
          return (await new Promise<unknown>((r) => {
            resolveFirst = r;
          })) as never;
        }
        return { ok: true, version: '2.0', durationMs: 1 };
      },
    });
    const p1 = reg.list();
    reg.invalidate();
    resolveFirst({ ok: false, reason: 'missing', durationMs: 1 });
    await p1;
    const r2 = await reg.list();
    expect(r2[0]?.installed).toBe(true);
    expect(calls).toBe(2);
  });

  it('F1049 & F1050: fractional (0, 1) limits fall back instead of flooring to 0', () => {
    expect(positiveLimit(0.5, 1000)).toBe(1000);
    const handler = new ACPProtocolHandler({
      transport: { send() {}, onMessage: () => () => {} } as never,
      defaultCwd: process.cwd(),
      runTurn: async () => ({ stopReason: 'end_turn' }),
      maxSessions: 0.5,
    });
    expect((handler as unknown as { maxSessions: number }).maxSessions).toBeGreaterThan(0);
  });
});
