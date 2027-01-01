import { describe, expect, it } from 'vitest';
import { detectAtMention, matchSlash } from '../src/components/ChatInput/slash-commands.js';
import { shallowEqual } from '../src/stores/viz-graph-helpers.js';

describe('Wave 15E webui regressions (F1291-F1292)', () => {
  it('F1291: matchSlash matches uppercase external commands and detectAtMention clamps out-of-bounds cursor', () => {
    const matched = matchSlash('/Deploy', [
      { name: '/Deploy', description: 'Deploy', category: 'External' } as never,
    ]);
    expect(matched).toHaveLength(1);
    expect(detectAtMention('hello', 10)).toBeNull();
  });

  it('F1292: shallowEqual checks own keys so disjoint undefined/prototype keys return false', () => {
    expect(shallowEqual({ x: undefined }, { y: undefined })).toBe(false);
    expect(shallowEqual({ toString: Object.prototype.toString }, { other: 1 })).toBe(false);
  });
});
