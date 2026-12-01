import { mkdtemp, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ChronicleJournal, ChronicleQueryEngine, createChronicleContext } from '../src/index.js';
import { isChronicleEvent, relationKeys } from '../src/query-matching.js';
import type { ChronicleEvent } from '../src/types.js';

/**
 * `attributes` is an arbitrary record at the journal trust boundary: the
 * acceptance gate (isChronicleEvent) validates it only as a record, and
 * journal.append accepts any shape. relationKeys used to cast
 * `attributes.resources` to an array and for...of it, so a metrics.rollup
 * carrying a truthy NON-iterable resources value (object/number/boolean) threw
 * TypeError out of EVERY graph pass — query.ts calls relationKeys on each
 * scanned event and each selected node with no per-event catch, and the SQLite
 * engine shares the function. One malformed rollup killed the whole graph
 * query, against the engine's own robustness design (invalid lines are counted
 * and skipped, never fatal). The resources read is now Array.isArray-guarded
 * like every other attribute access in the function.
 */

const tempDirs: string[] = [];
afterEach(async () =>
  Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true }))),
);

const TS = '2026-12-01T00:00:00.000Z';

function rollupEvent(resources: unknown): ChronicleEvent {
  return {
    schemaVersion: 1,
    eventId: 'evt-rollup-1',
    eventType: 'metrics.rollup',
    occurredAt: TS,
    observedAt: TS,
    persistedAt: TS,
    sequence: 0,
    previousHash: '0'.repeat(64),
    hash: 'a'.repeat(64),
    scope: { installationId: 'i', machineId: 'm' },
    correlation: { traceId: 'trace-1', spanId: 'span-1' },
    attributes: { signal: 'tool.resource.observed', resources },
  } as unknown as ChronicleEvent;
}

describe('relationKeys tolerates non-array resources on a validated rollup', () => {
  it('keeps the event at the acceptance gate and extracts relations for resources: {}', () => {
    const event = rollupEvent({});
    expect(isChronicleEvent(event)).toBe(true);
    expect(() => relationKeys(event)).not.toThrow();
    expect(relationKeys(event).map((r) => r.key)).toContain('trace:trace-1');
  });

  it('survives a numeric resources value', () => {
    const event = rollupEvent(42);
    expect(isChronicleEvent(event)).toBe(true);
    expect(() => relationKeys(event)).not.toThrow();
  });

  it('still extracts resource_lineage from a well-formed resources array', () => {
    const event = rollupEvent([{ id: 'file:src/a.ts', kind: 'file' }]);
    const keys = relationKeys(event).map((r) => r.key);
    expect(keys).toContain('resource_lineage:file:src/a.ts');
    expect(keys).toContain('trace:trace-1');
  });

  it('handles an absent resources attribute', () => {
    const event = rollupEvent(undefined);
    expect(relationKeys(event).map((r) => r.key)).toContain('trace:trace-1');
  });
});

describe('graph() survives a persisted rollup with malformed resources', () => {
  it('returns the graph instead of throwing when resources is an object', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'chronicle-graph-resources-'));
    tempDirs.push(dir);
    const partition = path.join(dir, 'chronicle', '2026-12-01.events.jsonl');
    const journal = new ChronicleJournal({ filePath: partition });
    const context = createChronicleContext(
      { installationId: 'i', machineId: 'm', projectId: 'p', sessionId: 's' },
      'trace',
    );
    // A well-formed seed sharing the trace, and the malformed rollup appended
    // through the public journal API (attributes is an arbitrary record).
    await journal.append({
      eventType: 'tool.executed',
      scope: context.scope,
      correlation: { ...context.correlation, toolCallId: 'tc-1' },
      outcome: 'success',
      occurredAt: TS,
      attributes: { tool: { name: 'read' } },
    });
    await journal.append({
      eventType: 'metrics.rollup',
      scope: context.scope,
      correlation: context.correlation,
      outcome: 'success',
      occurredAt: TS,
      attributes: { signal: 'tool.resource.observed', resources: {} },
    });

    const engine = await ChronicleQueryEngine.fromDirectory(dir);
    const result = await engine.graph({});
    const ids = result.nodes.map((node) => node.eventId);
    expect(ids).toHaveLength(2);
    expect(result.edges.length).toBeGreaterThan(0);
  });
});
