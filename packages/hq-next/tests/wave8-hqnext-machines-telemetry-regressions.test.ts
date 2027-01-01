import { describe, expect, it } from 'vitest';
import { machineSummaries } from '../src/features/machines/model.js';
import { labelSpend, sessionSpend } from '../src/features/telemetry/model.js';

describe('Wave 8 HQ-Next regressions (F1100, F1103)', () => {
  it('F1100: machineSummaries guards Object.prototype keys on snapshot.machineLabels', () => {
    const res = machineSummaries(
      {
        clients: [],
        machines: [],
        projects: [],
        sessions: [],
        liveSessions: [],
        machineLabels: {},
        offlineMachines: [
          { key: 'toString', machineIds: ['m1'], lastSeenAt: '2026-01-01T00:00:00Z', projects: [] },
        ],
      } as never,
      [],
    );
    expect(res[0]?.labels).toEqual([]);
  });

  it('F1103: sessionSpend and labelSpend ignore NaN entries without poisoning totals or shares', () => {
    const sess = sessionSpend([
      {
        sessionId: 's1',
        projectName: 'p1',
        machineId: 'm1',
        agents: [
          { status: 'running', costUsd: 5, tokensIn: 1000, tokensOut: 0 },
          { status: 'running', costUsd: Number.NaN, tokensIn: Number.NaN, tokensOut: 0 },
        ],
      },
    ] as never);
    expect(sess).toHaveLength(1);
    expect(sess[0]?.costUsd).toBe(5);

    const labels = labelSpend(
      [
        {
          ts: 1,
          costUsd: 10,
          inputTokens: 0,
          outputTokens: 0,
          toolCalls: 0,
          byMachine: {
            m1: { costUsd: 10, inputTokens: 100, outputTokens: 50 },
            m2: { costUsd: Number.NaN, inputTokens: 0, outputTokens: 0 },
          },
        },
      ] as never,
      { m1: ['prod'], m2: ['dev'] },
    );
    expect(labels.find((r) => r.key === 'prod')?.share).toBe(1);
  });
});
