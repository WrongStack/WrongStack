import { describe, expect, it } from 'vitest';
import { EMPTY_LOOM_VIEW, reduceLoomFrame } from '../src/lib/loom-view.js';

describe('reduceLoomFrame own-property runId lookup (F3168)', () => {
  it('ignores loom.run.event frames whose unopened runId matches an Object.prototype property', () => {
    for (const runId of ['toString', 'constructor', 'valueOf', 'hasOwnProperty']) {
      const next = reduceLoomFrame(EMPTY_LOOM_VIEW, {
        type: 'loom.run.event',
        payload: { runId, event: { seq: 1, at: '', type: 'node.started', node: 'a' } },
      } as never);
      expect(next).toBe(EMPTY_LOOM_VIEW);
    }
  });
});
