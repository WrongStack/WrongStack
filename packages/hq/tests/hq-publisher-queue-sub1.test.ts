import { describe, expect, it } from 'vitest';
import { PublisherQueue } from '../src/publisher-queue.js';

describe('PublisherQueue maxQueuedMessages', () => {
  it.each([1, 1.5])('keeps only the newest frame under a %s-message cap', (cap) => {
    const queue = new PublisherQueue(cap, 1024);
    expect(queue.enqueue('old')).toBe(true);
    expect(queue.enqueue('new')).toBe(true);
    expect(queue.length).toBeLessThanOrEqual(cap);
    expect(queue.getStats()).toMatchObject({
      entries: 1,
      bytes: 3,
      droppedFrames: 1,
      droppedBytes: 3,
    });
    expect(queue.spliceBatch().map((frame) => frame.serialized)).toEqual(['new']);
  });

  it('drops frames when maxQueuedMessages is less than 1', () => {
    const q = new PublisherQueue(0.5, 1024);
    expect(q.enqueue('{"a":1}')).toBe(false);
    expect(q.length).toBe(0);
  });
});
