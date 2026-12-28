import type { BrainDecisionRequest } from '@wrongstack/contracts/types/brain';
import { expect, it } from 'vitest';
import { BrainDecisionCache } from '../src/brain/brain-cache.js';

it.each(['set', 'peek', 'get'] as const)('isolates cached answers from mutations via %s', (via) => {
  const cache = new BrainDecisionCache({ enabled: true, now: () => 1 });
  const request: BrainDecisionRequest = {
    id: 'a',
    source: 'director',
    question: 'Retry?',
    risk: 'high',
    fallback: 'deny',
  };
  const answer = { type: 'answer' as const, text: 'no' };
  expect(cache.set(request, answer, 'llm')).toBe(true);
  const exposed = via === 'set' ? answer : cache[via](request);
  if (exposed?.type !== 'answer') throw new Error('Expected a cached answer');
  exposed.text = 'yes';
  expect(cache.get({ ...request, id: 'b' })).toEqual({ type: 'answer', text: 'no' });
});

it('keeps the original denial reason across replays', () => {
  const cache = new BrainDecisionCache({ enabled: true, now: () => 1 });
  const request: BrainDecisionRequest = {
    id: 'a',
    source: 'director',
    question: 'Retry?',
    risk: 'high',
    fallback: 'deny',
  };
  cache.set(request, { type: 'deny', reason: 'over budget' }, 'council');
  const replay = cache.get(request);
  if (replay?.type !== 'deny') throw new Error('Expected a cached denial');
  replay.reason = 'edited';
  expect(cache.peek(request)).toEqual({ type: 'deny', reason: 'over budget' });
});
