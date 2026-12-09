import { beforeEach, describe, expect, it, vi } from 'vitest';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const tailCalls: Array<ReturnType<typeof deferred<{ offset: number; tail: boolean }>>> = [];
const pollOffsets: Array<number | null | undefined> = [];

vi.mock('../src/platform', () => ({
  request: async (method: string, payload: Record<string, unknown>) => {
    if (method === 'project.events' && payload.tail === true) {
      const gate = deferred<{ offset: number; tail: boolean }>();
      tailCalls.push(gate);
      return gate.promise;
    }
    if (method === 'project.events') {
      pollOffsets.push(payload.offset as number | null | undefined);
      return {
        offset: typeof payload.offset === 'number' ? payload.offset : 0,
        events: [],
        hasMore: false,
      };
    }
    return {};
  },
}));

import { JournalTail } from '../src/journal-tail';
import { createRecoveryLog, rewindRecord, type SavedRecoveryLog } from '../src/recovery-log';

function memoryStorage(value: SavedRecoveryLog | null = null) {
  const slot = { revision: value === null ? 0 : 1, value };
  let saveCalls = 0;
  return {
    slot,
    get saveCalls() {
      return saveCalls;
    },
    storage: {
      get: async () => ({ revision: slot.revision, value: structuredClone(slot.value) }),
      save: async (next: SavedRecoveryLog | null, expected: number) => {
        if (expected !== slot.revision) throw new Error('DRAFT_CONFLICT');
        saveCalls += 1;
        slot.value = structuredClone(next);
        return ++slot.revision;
      },
    },
  };
}

function makeRecord(at: number) {
  return rewindRecord(
    {
      checkpoint: at,
      files: [`src/f${at}.ts`],
      errors: [],
      removedEvents: 1,
      messageCount: 2,
      promptText: `Prompt ${at}`,
      promptHasAttachments: false,
    },
    'rewind',
    '',
    at,
  );
}

beforeEach(() => {
  tailCalls.length = 0;
  pollOffsets.length = 0;
});

describe('F72: JournalTail ready() before listen() and stop() invalidation', () => {
  it('shares the in-flight tail locate when ready() is called before listen()', async () => {
    const tail = new JournalTail('proj-1', 60_000);
    const readyPromise = tail.ready();
    const stop = tail.listen(() => {});

    expect(tailCalls).toHaveLength(1);
    tailCalls[0]!.resolve({ offset: 777, tail: true });
    await readyPromise;
    await Promise.resolve();
    await Promise.resolve();
    stop();

    expect(pollOffsets[0]).toBe(777);
  });

  it('ignores a stale locate() result after stop() and uses the fresh offset on re-listen', async () => {
    const tail = new JournalTail('proj-2', 60_000);
    const stopA = tail.listen(() => {});
    const staleGate = tailCalls[0]!;
    stopA();

    const stopB = tail.listen(() => {});
    const freshGate = tailCalls[1]!;

    staleGate.resolve({ offset: 111, tail: true });
    await Promise.resolve();
    await Promise.resolve();

    freshGate.resolve({ offset: 999, tail: true });
    await tail.ready();
    await Promise.resolve();
    await Promise.resolve();
    stopB();

    expect(pollOffsets[0]).toBe(999);
  });
});

describe('F74: DurableSessionLog.attach() persists pre-attach records at bounded capacity', () => {
  it('persists a pre-attach entry even when storage is already at the 50-entry cap', async () => {
    const fullEntries = Array.from({ length: 50 }, (_, i) => makeRecord(50 - i));
    const store = memoryStorage({ version: 1, entries: fullEntries });
    const log = createRecoveryLog();

    await log.record('s1', makeRecord(51));
    await log.attach('s1', store.storage);

    expect(store.saveCalls).toBe(1);
    expect(store.slot.value?.entries).toHaveLength(50);
    expect(store.slot.value?.entries[0]?.at).toBe(51);

    const restarted = createRecoveryLog();
    await restarted.attach('s1', store.storage);
    expect(restarted.list('s1')[0]?.at).toBe(51);
    expect(store.saveCalls).toBe(1);
  });

  it('does not write back during attach() when no pre-attach entries were recorded', async () => {
    const fullEntries = Array.from({ length: 50 }, (_, i) => makeRecord(50 - i));
    const store = memoryStorage({ version: 1, entries: fullEntries });
    const log = createRecoveryLog();

    await log.attach('s1', store.storage);
    expect(store.saveCalls).toBe(0);
    expect(log.list('s1')).toHaveLength(50);
  });
});
