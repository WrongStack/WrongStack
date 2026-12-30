import { describe, expect, it, vi } from 'vitest';
import {
  type ChronicleProjectServerClient,
  ChronicleRemoteJournal,
} from '../src/project-server-client.js';

describe('ChronicleRemoteJournal dispose idempotency regression', () => {
  it('does not call flush or close again after dispose()', async () => {
    const call = vi.fn(async (op: string) => (op === 'append' ? [{ id: 'ev-1' }] : {}));
    const close = vi.fn(async () => undefined);
    const client = { call, close } as unknown as ChronicleProjectServerClient;

    const journal = new ChronicleRemoteJournal(
      {
        projectRoot: '/tmp/p',
        globalRoot: '/tmp/g',
        projectId: 'p',
        projectDir: '/tmp/p',
        workspaceId: 'w',
        batchWindowMs: 0,
      },
      client,
    );
    journal.append({ type: 'test', scope: { sessionId: 's1' } } as never);

    await journal.dispose();
    const flushesAfterFirst = call.mock.calls.filter(([op]) => op === 'flush').length;
    expect(flushesAfterFirst).toBe(1);
    expect(close).toHaveBeenCalledTimes(1);

    await journal.dispose();
    await journal.flush();
    const flushesAfterSecond = call.mock.calls.filter(([op]) => op === 'flush').length;
    expect(flushesAfterSecond).toBe(1);
    expect(close).toHaveBeenCalledTimes(1);
  });
});
