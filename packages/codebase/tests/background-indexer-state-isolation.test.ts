import { afterEach, describe, expect, it } from 'vitest';
import {
  isIndexing,
  onIndexStateChange,
  resetIndexStateForTesting,
  runStartupIndex,
} from '../src/background-indexer.js';

afterEach(() => {
  resetIndexStateForTesting();
});

describe('background-indexer state listener isolation', () => {
  it('keeps _indexing consistent and notifies sibling listeners when one listener throws', async () => {
    const seen: boolean[] = [];
    const unsubBad = onIndexStateChange(() => {
      throw new Error('subscriber failure');
    });
    const unsubGood = onIndexStateChange((state) => {
      seen.push(state.indexing);
    });

    const ac = new AbortController();
    ac.abort();
    try {
      await expect(
        runStartupIndex({ projectRoot: '/nonexistent-project-root', signal: ac.signal }),
      ).rejects.toThrow();
    } finally {
      unsubBad();
      unsubGood();
    }

    expect(isIndexing()).toBe(false);
    expect(seen[0]).toBe(true);
    expect(seen.at(-1)).toBe(false);
  });
});
