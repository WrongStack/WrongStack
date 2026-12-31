import { describe, expect, it } from 'vitest';
import { ChronicleRemoteJournal } from '../src/project-server-client.js';

describe('ChronicleRemoteJournal dispose race (F749)', () => {
  it('rejects append() called while dispose() is awaiting flush()', async () => {
    let flushEntered!: () => void;
    const flushStarted = new Promise<void>((r) => {
      flushEntered = r;
    });
    let releaseFlush!: () => void;
    const flushGate = new Promise<void>((r) => {
      releaseFlush = r;
    });
    let closed = false;
    let callsAfterClose = 0;
    const client = {
      call: async (method: string) => {
        if (closed) callsAfterClose++;
        if (method === 'flush') {
          flushEntered();
          await flushGate;
          return { ok: true };
        }
        return [{ id: '1' }];
      },
      close: async () => {
        closed = true;
      },
    } as never;

    const journal = new ChronicleRemoteJournal(
      {
        projectRoot: '/tmp',
        globalRoot: '/tmp/global',
        projectId: 'p1',
        projectDir: '/tmp/project',
        workspaceId: 'w1',
        batchWindowMs: 5,
      },
      client,
    );
    const ev = { kind: 'turn', actor: 'agent', sessionId: 's1', summary: 'test' } as never;
    await journal.append(ev);
    const disposing = journal.dispose();
    await flushStarted;

    const late = journal.append(ev);
    releaseFlush();
    await disposing;
    await expect(late).rejects.toThrow();
    expect(callsAfterClose).toBe(0);
  });
});
