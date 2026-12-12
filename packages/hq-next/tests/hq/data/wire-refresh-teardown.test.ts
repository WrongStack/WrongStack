import { describe, expect, it, vi } from 'vitest';
import { useHqStore } from '../../../src/hq/data/store/index.js';
import { armSnapshotRefresh } from '../../../src/hq/data/wire.js';

describe('armSnapshotRefresh teardown cancellation (F3166)', () => {
  it('ignores in-flight snapshot responses and skips follow-up fetches after unsubscribe', async () => {
    let fetchCount = 0;
    let resolveFirst!: (res: Response) => void;
    const mkRes = () =>
      new Response(
        JSON.stringify({
          generatedAt: new Date().toISOString(),
          projects: [],
          clients: [],
          totals: { projects: 0, clients: 0, sessions: 0, tasks: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        });
      }
      return Promise.resolve(mkRes());
    });

    try {
      useHqStore.setState({ snapshot: null, connected: false, needsSnapshotRefresh: false });
      const unsubscribe = armSnapshotRefresh(useHqStore);

      useHqStore.getState().setNeedsSnapshotRefresh(true);
      useHqStore.getState().setNeedsSnapshotRefresh(true);
      unsubscribe();

      resolveFirst(mkRes());
      for (let i = 0; i < 20; i++) await Promise.resolve();

      expect(useHqStore.getState().snapshot).toBeNull();
      expect(useHqStore.getState().connected).toBe(false);
      expect(fetchCount).toBe(1);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
