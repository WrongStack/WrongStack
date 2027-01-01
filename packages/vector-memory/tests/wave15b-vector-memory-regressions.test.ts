import { describe, expect, it } from 'vitest';
import { fuseWithVectorMemory } from '../src/sage-fusion.js';

describe('Wave 15B vector-memory regressions (F1256)', () => {
  it('F1256: fuseWithVectorMemory drops non-finite vector scores even when threshold is omitted', async () => {
    const sage = [{ id: 's1', text: 'hello world' }] as never;
    const nanHit = [
      {
        score: Number.NaN,
        entry: { id: 'v1', text: 'hello world', metadata: { sageId: 's1' } },
      },
    ] as never;
    const res = await fuseWithVectorMemory('hello', sage, { vectorHits: nanHit });
    expect(res[0]?.source).toBe('lexical');
    expect(res[0]?.vectorScore).toBeNull();
  });
});
