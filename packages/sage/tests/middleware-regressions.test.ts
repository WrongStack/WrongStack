import * as os from 'node:os';
import { describe, expect, it } from 'vitest';
import { InjectionTracker } from '../src/middleware/injection-tracker.js';
import { createSagePathRemapMiddleware } from '../src/middleware/path-remap.js';
import { StoreFaultBreaker } from '../src/middleware/tool-call-memory-breaker.js';

describe('sage middleware regressions', () => {
  it('refreshes LRU position in activeContextBySession on snapshotContextParts (F3116)', () => {
    const tracker = new InjectionTracker({ maxEntries: 2 });
    const text = 'The live Config object is frozen at boot and throws on assign';
    tracker.record('m1', text, 1000, 'leader');
    tracker.record('m2', 'Another distinct memory for sub1 testing', 1000, 'sub1');

    tracker.snapshotContext(text, 'leader', 1000);
    tracker.snapshotContext('Another distinct memory for sub1 testing', 'sub1', 1001);
    tracker.snapshotContext(text, 'leader', 1002);
    tracker.snapshotContext('other', 'sub2', 1003);

    expect(tracker.activeMemoryIds('leader').has('m1')).toBe(true);
    expect(tracker.activeMemoryIds('sub1').has('m2')).toBe(false);
  });

  it('admits only a single half-open probe in StoreFaultBreaker.isOpen (F3117)', () => {
    const breaker = new StoreFaultBreaker({ threshold: 1, cooldownMs: 1_000 });
    breaker.recordFailure(new Error('SQLITE_IOERR: disk I/O error'), 0);

    expect(breaker.isOpen(1_001)).toBe(false);
    expect(breaker.isOpen(1_001)).toBe(true);

    breaker.recordSuccess();
    expect(breaker.isOpen(1_002)).toBe(false);
  });

  it('isolates path-remap hourly rate limits per middleware instance (F3118)', async () => {
    const makeMem = (file: string) => {
      let updates = 0;
      const surface = {
        async listSage() {
          return [
            {
              id: 'm1',
              text: `See ${file}`,
              status: 'active',
              anchors: [{ kind: 'file', path: file }],
            },
          ];
        },
        async updateSage() {
          updates++;
        },
      };
      return { memory: { getCapability: () => surface } as never, getUpdates: () => updates };
    };

    const root = os.tmpdir();
    const memA = makeMem('src/a.ts');
    const memB = makeMem('src/x.ts');
    const mwA = createSagePathRemapMiddleware({ memory: memA.memory, maxPerHour: 1 });
    const mwB = createSagePathRemapMiddleware({ memory: memB.memory, maxPerHour: 1 });

    await mwA.handler(
      {
        toolUse: { id: 'u1', name: 'bash', input: { command: 'git mv src/a.ts src/b.ts' } },
        ctx: { projectRoot: root, cwd: root },
      } as never,
      async (p) => ({ ...p, result: { content: 'ok', is_error: false } }) as never,
    );
    await mwB.handler(
      {
        toolUse: { id: 'u2', name: 'bash', input: { command: 'git mv src/x.ts src/y.ts' } },
        ctx: { projectRoot: root, cwd: root },
      } as never,
      async (p) => ({ ...p, result: { content: 'ok', is_error: false } }) as never,
    );

    expect(memA.getUpdates()).toBe(1);
    expect(memB.getUpdates()).toBe(1);
  });
});
