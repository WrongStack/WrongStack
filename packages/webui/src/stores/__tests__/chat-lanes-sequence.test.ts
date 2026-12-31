import { describe, expect, it } from 'vitest';
import { useChatLanes } from '../chat-lanes-registry.js';
import { nextQueueItemId, setEnqueueSequence } from '../chat-queue-helpers.js';

describe('chat-lanes-registry rehydration sequence monotonicity (F854)', () => {
  it('preserves the maximum itemId across lanes instead of overwriting downward', () => {
    const merge = useChatLanes.persist.getOptions().merge!;
    const current = useChatLanes.getState();
    setEnqueueSequence(0);
    merge(
      {
        lanes: {
          a: { queue: [{ text: 'one', mode: 'queue', addedAt: 1, itemId: 5 }] },
          b: { queue: [{ text: 'two', mode: 'queue', addedAt: 2, itemId: 2 }] },
        },
      },
      current,
    );
    expect(nextQueueItemId()).toBe(6);
  });
});
