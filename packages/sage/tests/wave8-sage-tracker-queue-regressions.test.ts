import { describe, expect, it } from 'vitest';
import { InjectionTracker } from '../src/middleware/injection-tracker.js';
import { SqliteMutationQueue } from '../src/sqlite-store-mutation-queue.js';

describe('Wave 8 Sage regressions (F1094, F1097)', () => {
  it('F1094: InjectionTracker clamps negative maxEntries to 0 without infinite loop', () => {
    const tracker = new InjectionTracker({ maxEntries: -1 });
    expect(() => tracker.snapshotContext('hello')).not.toThrow();
  });

  it('F1097: unbalanced endOperation() does not underflow and deadlock drain()', async () => {
    const q = new SqliteMutationQueue();
    q.endOperation();
    const winner = await Promise.race([
      q.drain().then(() => 'drained'),
      new Promise<string>((r) => setTimeout(() => r('hung'), 30)),
    ]);
    expect(winner).toBe('drained');
  });
});
