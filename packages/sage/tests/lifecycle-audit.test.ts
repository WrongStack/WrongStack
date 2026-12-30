import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { scheduleConsolidation } from '../src/consolidation/schedule.js';
import { createHygieneRunner } from '../src/project-server-hygiene.js';

describe('sage lifecycle and timer sanitization (F85, F87)', () => {
  it('does not run afterMaintenance when disposed while hygiene() is in flight', async () => {
    let resolveHygiene!: (report: any) => void;
    let afterCalls = 0;
    const store: any = {
      hygiene: () =>
        new Promise((resolve) => {
          resolveHygiene = resolve;
        }),
      listConsolidationProposals: async () => [],
    };
    const runner = createHygieneRunner(store, {
      settleMs: 0,
      intervalMs: 60_000,
      afterMaintenance: async () => {
        afterCalls += 1;
      },
      log: () => {},
    });
    runner.schedule();
    await new Promise((r) => setTimeout(r, 20));
    runner.dispose();
    resolveHygiene({ examined: 0, deleted: 0, staled: 0, reviewCandidatesCreated: 0 });
    await new Promise((r) => setTimeout(r, 30));
    expect(afterCalls).toBe(0);
  });

  it('sanitizes NaN idleMs and checkIntervalMs in scheduleConsolidation', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-f87-test-'));
    try {
      let llmLookups = 0;
      const stop = scheduleConsolidation({
        stateDir: tmpDir,
        projectRoot: tmpDir,
        surface: {} as any,
        maxCalls: 1,
        getLlmCall: () => {
          llmLookups += 1;
          return undefined;
        },
        logger: { debug: () => {} } as any,
        now: () => 200_000_000,
        firstCheckMs: 0,
        checkIntervalMs: Number.NaN,
        idleMs: Number.NaN,
      });
      await new Promise((r) => setTimeout(r, 50));
      stop();
      expect(llmLookups).toBe(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
