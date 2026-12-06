import { describe, expect, it } from 'vitest';
import {
  nextQueueItemId,
  normalizeQueuedItem,
  setEnqueueSequence,
} from '../src/stores/chat-queue-helpers';

describe('setEnqueueSequence non-finite guard', () => {
  it('resets sequence to 0 instead of poisoning nextQueueItemId with NaN', () => {
    setEnqueueSequence(Number.NaN);
    expect(nextQueueItemId()).toBe(1);
    setEnqueueSequence(0);
  });
});

describe('normalizeQueuedItem images boundary', () => {
  const base = { text: 'ship it', mode: 'btw' as const, addedAt: 1_700_000_000_000, itemId: 42 };

  it('drops a malformed images value instead of handing it to the queue drain path', () => {
    const normalized = normalizeQueuedItem({ ...base, images: 'data:image/png;base64,AAAA' });

    expect(normalized).not.toBeNull();
    expect(normalized?.text).toBe('ship it');
    expect(normalized?.images).toBeUndefined();
  });

  it('keeps valid image records and filters malformed entries', () => {
    const image = {
      id: 'i1',
      dataUrl: 'data:image/png;base64,AAAA',
      mediaType: 'image/png',
      bytes: 4,
    };
    const normalized = normalizeQueuedItem({
      ...base,
      images: [image, null, { id: 'i2', dataUrl: 'data:', mediaType: 'image/png' }],
    });

    expect(normalized?.images).toEqual([image]);
  });

  it('control: keeps a normal queue item without images unchanged', () => {
    expect(normalizeQueuedItem(base)).toEqual(base);
  });
});
