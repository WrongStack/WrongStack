import type { TrustBoundary } from '@wrongstack/core/security';
import { describe, expect, it } from 'vitest';
import { createAutoHealer } from '../src/server/connections/auto-healer.js';
import type { ConnectionsHealthReport } from '../src/server/connections/types.js';

const allowBoundary = {
  evaluate: async () => ({ kind: 'allow', reason: 'ok' }),
} as unknown as TrustBoundary;

function errorReport(): ConnectionsHealthReport {
  return {
    checkedAt: Date.now(),
    services: [
      { id: 'kanban', name: 'Kanban', status: 'error', control: 'restart', message: 'down' },
    ],
  } as unknown as ConnectionsHealthReport;
}

describe('createAutoHealer dispose drain', () => {
  it('waits for an in-flight direct tick() to finish before dispose() resolves', async () => {
    let execStartedResolve!: () => void;
    const execStarted = new Promise<void>((r) => {
      execStartedResolve = r;
    });
    let releaseExec!: () => void;
    let execFinished = false;
    let disposedBeforeExec = false;

    const healer = createAutoHealer({
      enabled: true,
      projectRoot: () => '/repo',
      indexDir: () => undefined,
      trustBoundary: allowBoundary,
      collect: async () => errorReport(),
      execute: async () => {
        execStartedResolve();
        await new Promise<void>((r) => {
          releaseExec = r;
        });
        execFinished = true;
        return { serviceId: 'kanban', action: 'restart', success: true, message: 'ok' };
      },
    });

    const tickP = healer.tick();
    await execStarted;
    const disposeP = healer.dispose().then(() => {
      if (!execFinished) disposedBeforeExec = true;
    });
    for (let i = 0; i < 5; i++) await Promise.resolve();

    expect(disposedBeforeExec).toBe(false);
    releaseExec();
    await Promise.all([tickP, disposeP]);
    expect(execFinished).toBe(true);
    expect(disposedBeforeExec).toBe(false);
  });
});
