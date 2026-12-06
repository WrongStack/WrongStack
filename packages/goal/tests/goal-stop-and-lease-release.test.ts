import * as realFsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PhaseGraphBuilder } from '../src/phase-graph-builder.js';
import { PhaseOrchestrator } from '../src/phase-orchestrator.js';
import { PhaseStore } from '../src/phase-store.js';
import type { PhaseExecutionContext } from '../src/types.js';

const leaseReadFailures = vi.hoisted(() => ({ next: 0 }));
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  const readFile = ((...args: Parameters<typeof actual.readFile>) => {
    if (leaseReadFailures.next > 0 && String(args[0]).endsWith('.active-run.lock')) {
      leaseReadFailures.next -= 1;
      return Promise.reject(Object.assign(new Error('EBUSY: resource busy'), { code: 'EBUSY' }));
    }
    return actual.readFile(...args);
  }) as typeof actual.readFile;
  return { ...actual, readFile, default: { ...actual, readFile } };
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('verify gate stop during the Brain consultation (F3050)', () => {
  it('runs no repair after stop()', async () => {
    const graph = await new PhaseGraphBuilder({
      title: 'g',
      phases: [
        {
          name: 'P1',
          description: 'd',
          priority: 'high',
          estimateHours: 1,
          parallelizable: false,
          taskTemplates: [
            { title: 't1', description: 'd', type: 'feature', priority: 'high', estimateHours: 1 },
          ],
        },
      ],
    }).build();
    const log: string[] = [];
    let stopped = false;
    const brainEntered = deferred<void>();
    const brainGate = deferred<{ type: 'answer'; optionId: string; text: string }>();
    const ctx: PhaseExecutionContext = {
      executeTask: async () => 'done',
      verifyPhase: async () => ({ ok: false, output: 'typecheck failed' }),
      repairPhase: async (_p, _f, attempt) => {
        log.push(`repair#${attempt}${stopped ? ' after stop' : ''}`);
      },
      brain: {
        decide: async () => {
          brainEntered.resolve();
          return brainGate.promise;
        },
      },
    } as PhaseExecutionContext;
    const orch = new PhaseOrchestrator({
      graph,
      ctx,
      maxVerifyAttempts: 2,
      taskTimeoutMs: 0,
      maxRetries: 0,
    });
    const run = orch.start();
    await brainEntered.promise;
    orch.stop();
    stopped = true;
    brainGate.resolve({ type: 'answer', optionId: 'continue_repair', text: 'continue' });
    await run;
    expect(log.filter((e) => e.endsWith('after stop'))).toEqual([]);
  });
});

describe('run-lease release with an unreadable lease (F3051)', () => {
  it('does not report success while the lease stays on disk', async () => {
    const base = await realFsp.mkdtemp(path.join(os.tmpdir(), 'goal-lease-release-'));
    try {
      const store = new PhaseStore({ baseDir: base });
      const release = await store.acquireRunLease('host:1:goalA');
      leaseReadFailures.next = 1;
      await release().catch(() => undefined);
      await release().catch(() => undefined);
      const next = await store.acquireRunLease('host:1:goalB');
      await next();
    } finally {
      leaseReadFailures.next = 0;
      await realFsp.rm(base, { recursive: true, force: true });
    }
  });
});
