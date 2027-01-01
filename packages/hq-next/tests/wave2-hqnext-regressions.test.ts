import { describe, expect, it } from 'vitest';
import { buildAttentionItems } from '../src/features/attention/model.js';
import { isFailedTool } from '../src/features/transcript/model.js';
import { reloadHqLocalPrefs, setHqFleetPrefs } from '../src/hq/data/local-prefs.js';
import { applyLiveBatch } from '../src/hq/domain/transcript-store.js';
import { derivePendingApprovals } from '../src/hq/domain/use-pending-approvals.js';

describe('hq-next Wave 2 regressions (F934, F935, F936, F937)', () => {
  it('does not drop host health alerts when a healthy process precedes a sick process on the same host', () => {
    const healthy = {
      machineId: 'm1',
      hostname: 'box1',
      status: 'online',
      lastSeenAt: 1000,
      sessions: [],
    };
    const sick = {
      machineId: 'm2',
      hostname: 'box1',
      status: 'online',
      lastSeenAt: 1000,
      sessions: [],
      health: { diskFreePct: 2, memoryFreePct: 2, cpuPct: 10 },
      healthProblems: ['memory'],
    };
    const items = buildAttentionItems({
      snapshot: { machines: [healthy, sick], sessions: [], goals: [], alerts: [] } as never,
      approvals: [],
      questions: [],
      commands: [],
      alerts: [],
      rules: [],
      now: 1000,
    });
    expect(items.some((i) => i.id.includes('host-memory'))).toBe(true);
  });

  it('drops approvals with missing or non-finite deadlineAt', () => {
    const req = (id: string, deadlineAt: unknown) => ({
      type: 'approval.requested',
      timestamp: 100,
      clientId: 'c1',
      projectId: 'p1',
      sessionId: 's1',
      payload: { toolUseId: id, tool: 'bash', summary: 'run', deadlineAt },
    });
    expect(
      derivePendingApprovals(
        [req('a', Number.NaN) as never, req('b', undefined) as never],
        [],
        1000,
      ),
    ).toEqual([]);
  });

  it('preserves failure status when a live tool result has role=error without isError', () => {
    const next = applyLiveBatch(
      {
        entries: [],
        seen: new Set(),
        fetchedStreamedKeys: [],
        consumedBatches: new Set(),
        openTools: new Map(),
        rev: 0,
      },
      1,
      [
        {
          role: 'tool',
          tool: 'bash',
          toolUseId: 'tu1',
          toolInput: '{}',
          text: '',
          timestamp: 1,
        } as never,
        { role: 'error', toolUseId: 'tu1', text: 'denied', timestamp: 2 } as never,
      ],
    );
    expect(isFailedTool(next.entries[0]!)).toBe(true);
  });

  it('handles restricted window.localStorage getter SecurityError without throwing', () => {
    const hadWindow = 'window' in globalThis;
    const origWindow = (globalThis as Record<string, unknown>)['window'];
    try {
      const restricted = {};
      Object.defineProperty(restricted, 'localStorage', {
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
        configurable: true,
      });
      (globalThis as Record<string, unknown>)['window'] = restricted;
      expect(() => reloadHqLocalPrefs()).not.toThrow();
      expect(() => setHqFleetPrefs({ hideIdle: true })).not.toThrow();
    } finally {
      if (hadWindow) (globalThis as Record<string, unknown>)['window'] = origWindow;
      else delete (globalThis as Record<string, unknown>)['window'];
    }
  });
});
