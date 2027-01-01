import { describe, expect, it } from 'vitest';
import { approvalGrantExpiry } from '../src/approval-bridge.js';
import { hqAuthContentHash } from '../src/auth-content-hash.js';
import { startFleetTelemetryBridge } from '../src/fleet-bridge.js';
import { summarizeHqToolArgs } from '../src/redaction.js';

describe('Wave 4 HQ regressions (F984, F985, F986, F987)', () => {
  it('F984: summarizeHqToolArgs scrubs secrets inside path-keyed arguments', () => {
    const secret = 'ghp_123456789012345678901234567890123456';
    const out = summarizeHqToolArgs(
      { path: `configs/${secret}.txt` },
      { policy: { toolArgs: 'summary', paths: 'project-relative' } },
    ) as { path?: unknown };
    expect(out.path).toBeDefined();
    expect(String(out.path)).not.toContain(secret);
  });

  it('F985: approvalGrantExpiry fails closed on NaN and -Infinity TTLs', () => {
    expect(approvalGrantExpiry('always', 1000, Number.NaN)).toBe(1000);
    expect(approvalGrantExpiry('always', 1000, Number.NEGATIVE_INFINITY)).toBe(1000);
    expect(approvalGrantExpiry('always', 1000, Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(approvalGrantExpiry('always', 1000, undefined)).toBeUndefined();
  });

  it('F986: hqAuthContentHash redacts browser/client token verifier fields', () => {
    const base = { version: 1 as const, updatedAt: '2026-01-01T00:00:00.000Z' };
    const h1 = hqAuthContentHash({
      ...base,
      browserTokens: [{ id: 't1', token: '', verifier: 'a'.repeat(64), createdAt: base.updatedAt }],
    });
    const h2 = hqAuthContentHash({
      ...base,
      browserTokens: [{ id: 't1', token: '', verifier: 'b'.repeat(64), createdAt: base.updatedAt }],
    });
    expect(h1).toBe(h2);
  });

  it('F987: fleet telemetry bridge normalizes Object.prototype status keys to idle', () => {
    const handlers: Record<string, (payload: unknown) => void> = {};
    const published: Array<{ subagents?: Array<{ subagentId: string; status: unknown }> }> = [];
    const stop = startFleetTelemetryBridge({
      events: {
        on(event: string, fn: (payload: unknown) => void) {
          handlers[event] = fn;
          return () => {
            delete handlers[event];
          };
        },
      } as never,
      publisher: {
        publishFleetSnapshot(payload: {
          subagents?: Array<{ subagentId: string; status: unknown }>;
        }) {
          published.push(payload);
        },
        onConnected: () => () => {},
      } as never,
      runId: 'r1',
      sessionId: 's1',
    });
    handlers['coordinator.stats']?.({
      activeSubagents: 1,
      subagentStatuses: [{ subagentId: 'a1', taskId: 't1', status: 'toString', assigned: true }],
    });
    stop();
    expect(published[0]?.subagents?.[0]?.status).toBe('idle');
  });
});
