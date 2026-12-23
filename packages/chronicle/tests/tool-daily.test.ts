/** The per-tool Chronicle rollup (`tool_daily`). */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ChronicleMetricsStore } from '../src/metrics-store.js';
import type { ChronicleEvent } from '../src/types.js';
import { CHRONICLE_SCHEMA_VERSION } from '../src/types.js';

function toolEvent(
  name: 'tool.started' | 'tool.executed' | 'tool.failed',
  toolName: string,
  occurredAt: string,
  extras: Record<string, unknown> = {},
): ChronicleEvent {
  return {
    schemaVersion: CHRONICLE_SCHEMA_VERSION,
    eventId: `e-${Math.random()}`,
    eventType: name,
    occurredAt,
    observedAt: occurredAt,
    persistedAt: occurredAt,
    sequence: 0,
    previousHash: '',
    hash: 'h',
    scope: { installationId: 'inst-1', machineId: 'machine-1', projectId: 'p1' },
    correlation: { traceId: 'trace-1', spanId: 'span-1' },
    attributes: { toolName, ...extras },
    outcome: name === 'tool.failed' ? 'failure' : 'success',
    ...(name === 'tool.executed' ? { durationNs: String(50_000_000) } : {}),
  };
}

describe('tool_daily rollup', () => {
  let dir: string;
  let store: ChronicleMetricsStore;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tool-daily-'));
    store = ChronicleMetricsStore.open(dir);
  });

  afterEach(async () => {
    store.close();
    await fs.rm(dir, { recursive: true, force: true });
  });

  const rowOf = (name: string) =>
    store['db']
      .prepare('SELECT invocations, failures FROM tool_daily WHERE tool_name = ?')
      .get(name) as { invocations: number; failures: number } | undefined;

  it('creates the tool_daily table on first open', () => {
    const row = store['db']
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='tool_daily'")
      .get() as { name: string } | undefined;
    expect(row?.name).toBe('tool_daily');
  });

  it('folds tool.started / tool.executed / tool.failed per-tool and per-day', () => {
    const ingester = (
      store as unknown as { ingester: { ingestEvent: (e: ChronicleEvent) => void } }
    ).ingester;
    // Day 1: bash — 1 started, 1 executed (success), 1 failed
    ingester.ingestEvent(toolEvent('tool.started', 'bash', '2026-07-01T10:00:00.000Z'));
    ingester.ingestEvent(
      toolEvent('tool.executed', 'bash', '2026-07-01T10:00:01.000Z', { ok: true }),
    );
    ingester.ingestEvent(toolEvent('tool.failed', 'bash', '2026-07-01T10:00:02.000Z'));
    // Day 2: read — 3 started, 3 executed (success)
    for (let i = 0; i < 3; i++) {
      ingester.ingestEvent(toolEvent('tool.started', 'read', '2026-07-02T10:00:00.000Z'));
      ingester.ingestEvent(
        toolEvent('tool.executed', 'read', '2026-07-02T10:00:01.000Z', { ok: true }),
      );
    }
    const bash = rowOf('bash');
    const read = rowOf('read');
    // bash: started(1) + executed(1) + failed(0) = 2 invocations, 1 failure
    expect(bash?.invocations).toBe(2);
    expect(bash?.failures).toBe(1);
    // read: 3 started + 3 executed across day 2
    expect(read?.invocations).toBe(6);
    expect(read?.failures).toBe(0);
  });

  it('drops events whose attributes.toolName is missing', () => {
    const ingester = (
      store as unknown as { ingester: { ingestEvent: (e: ChronicleEvent) => void } }
    ).ingester;
    ingester.ingestEvent({
      eventId: 'e-no-name',
      schemaVersion: CHRONICLE_SCHEMA_VERSION,
      eventType: 'tool.started',
      occurredAt: '2026-07-15T00:00:00.000Z',
      observedAt: '2026-07-15T00:00:00.000Z',
      persistedAt: '2026-07-15T00:00:00.000Z',
      sequence: 0,
      previousHash: '',
      hash: 'h',
      scope: { installationId: 'inst-1', machineId: 'machine-1' },
      correlation: { traceId: 'trace-1', spanId: 'span-1' },
      attributes: {},
      outcome: 'started',
    });
    expect(store['db'].prepare('SELECT * FROM tool_daily').all()).toHaveLength(0);
  });

  it('folds tool.executed with ok: false into failures rather than invocations in tool_daily', () => {
    const ingester = (
      store as unknown as { ingester: { ingestEvent: (e: ChronicleEvent) => void } }
    ).ingester;
    ingester.ingestEvent(
      toolEvent('tool.executed', 'bash', '2026-07-01T10:00:01.000Z', { ok: false }),
    );
    expect(rowOf('bash')).toEqual({ invocations: 0, failures: 1 });
  });
});
