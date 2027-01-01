import { describe, expect, it } from 'vitest';
import { fleetHealthRows } from '../src/features/machines/fleet-health.js';
import { mcpGroups, serverSentence } from '../src/features/mcp/model.js';
import { samplesForMachines } from '../src/features/telemetry/model.js';
import type { HqSnapshot } from '../src/lib/hq-types.js';
import { belongsToMachine, scopeSnapshot } from '../src/lib/scope.js';

describe('Wave 15A hq-next regressions (F1245-F1248)', () => {
  it('F1245: resolveTag resolves hostname-less clients through machineKeyResolver', () => {
    const snap = {
      machines: [{ machineId: 'm1', hostname: 'desk', projectIds: ['alpha'] }],
      projects: [{ projectId: 'alpha', name: 'Alpha', machineIds: ['m1'] }],
      clients: [{ clientId: 'c1', machineId: 'm1', projectId: 'alpha', connected: true }],
      sessions: [{ sessionId: 's1', clientId: 'c1', projectId: 'alpha', costUsd: 2 }],
      fleets: [{ runId: 'r1', clientId: 'c1', projectId: 'alpha', activeSubagents: 1 }],
      mcpServers: [{ name: 'db', clientId: 'c1', projectId: 'alpha' }],
      liveSessions: [],
      mailboxes: [],
      offlineMachines: [],
      totals: {},
      alerts: [],
    } as unknown as HqSnapshot;

    expect(belongsToMachine({ clientId: 'c1' }, 'host:desk', snap)).toBe(true);
    const scoped = scopeSnapshot(snap, { kind: 'machine', id: 'host:desk' });
    expect(scoped.sessions).toHaveLength(1);
    expect(scoped.fleets).toHaveLength(1);
    expect(scoped.mcpServers).toHaveLength(1);
  });

  it('F1246: fleetHealthRows selects newest timestamped point even when input is newest-first', () => {
    const machines = [
      {
        key: 'host:box',
        hostname: 'BOX',
        online: false,
        health: undefined,
        healthProblems: undefined,
        labels: [],
        attention: [],
      },
    ] as never;
    const rows = fleetHealthRows(machines, [
      {
        key: 'host:box',
        points: [
          {
            key: 'host:box',
            at: '2026-11-03T00:00:00.000Z',
            memUsedPct: 50,
            diskFreeBytes: 10e9,
            diskTotalBytes: 500e9,
            cpuCount: 4,
          },
          {
            key: 'host:box',
            at: '2026-11-02T00:00:00.000Z',
            memUsedPct: 40,
            diskFreeBytes: 100e9,
            diskTotalBytes: 500e9,
            cpuCount: 4,
          },
        ],
      },
    ]);
    expect(rows[0]?.diskFreeBytes).toBe(10e9);
    expect(rows[0]?.diskFreePct).toBe(2);
  });

  it('F1247: samplesForMachines ignores non-finite per-machine metrics', () => {
    const [row] = samplesForMachines(
      [
        {
          ts: 1000,
          costUsd: 5,
          inputTokens: 100,
          outputTokens: 50,
          toolCalls: 2,
          byMachine: {
            'host:a': { costUsd: 5, inputTokens: 100, outputTokens: 50, toolCalls: 2 },
            'host:b': {
              costUsd: Number.NaN,
              inputTokens: Number.POSITIVE_INFINITY,
              outputTokens: 0,
              toolCalls: Number.NaN,
            },
          },
        },
      ],
      new Set(['host:a', 'host:b']),
    );
    expect(row?.costUsd).toBe(5);
    expect(row?.inputTokens).toBe(100);
    expect(row?.toolCalls).toBe(2);
  });

  it('F1248: serverSentence and mcpGroups guard FAILURE_KIND and RANK with Object.hasOwn', () => {
    const mk = (name: string, overrides: Record<string, unknown>) =>
      ({
        name,
        clientId: 'c1',
        projectId: 'p1',
        healthState: 'healthy',
        healthChecks: [],
        consecutiveFailures: 0,
        reconnectCount: 0,
        inFlightCalls: 0,
        ...overrides,
      }) as never;

    const sentence = serverSentence(
      mk('db', { healthState: 'failed', lastFailureKind: 'toString' }),
    );
    expect(sentence).not.toContain('[native code]');

    const groups = mcpGroups(
      [mk('alpha', { healthState: 'restarting' }), mk('zeta', { healthState: 'failed' })],
      [],
      [],
    );
    expect(groups[0]?.rows[0]?.server.name).toBe('zeta');
  });
});
