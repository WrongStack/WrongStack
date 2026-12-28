import { EventBus } from '@wrongstack/contracts/kernel/events';
import type { BrainDecisionRequest } from '@wrongstack/contracts/types/brain';
import { expect, it } from 'vitest';
import { BrainDecisionCache } from '../src/brain/brain-cache.js';

it.each([499, 500])('routes a reused id to its latest verdict after %i older replays', (count) => {
  const events = new EventBus();
  const cache = new BrainDecisionCache({ enabled: true, events, now: () => 1 });
  const older: BrainDecisionRequest = {
    id: 'shared',
    source: 'director',
    question: 'Extend budget?',
    risk: 'high',
    fallback: 'deny',
  };
  const newer = { ...older, question: 'Retry task?' };
  cache.start();
  try {
    cache.set(older, { type: 'answer', text: 'yes', rationale: 'ok' }, 'llm');
    cache.set(newer, { type: 'answer', text: 'no', rationale: 'failed' }, 'llm');
    for (let i = 0; i < count; i++) {
      cache.get({ ...older, id: String(i) });
    }
    expect(cache.snapshot().hits).toBe(count);
    expect(cache.peek(newer)).toBeDefined();
    events.emit('brain.outcome', { requestId: 'shared', outcome: 'failure', at: 2 });
    expect(cache.peek(newer)).toBeUndefined();
    expect(cache.peek(older)).toBeDefined();
  } finally {
    cache.stop();
  }
});
