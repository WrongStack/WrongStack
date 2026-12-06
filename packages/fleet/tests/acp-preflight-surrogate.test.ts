import { describe, expect, it } from 'vitest';
import { buildAcpPreflightContext } from '../src/acp-preflight-context.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('ACP preflight context truncation', () => {
  it('never cuts a memory in half through an emoji (per-memory 360-char cap)', async () => {
    // truncateText(content, 360) used `slice(0, 359)`: the emoji's high half sits at index 358.
    const content = `${'m'.repeat(358)}😀 and the rest of the memory`;
    const block = await buildAcpPreflightContext({
      taskDescription: 'fix',
      sources: { fetchMemories: async () => [{ id: 'm1', content }] },
      options: { maxChars: 4_000 },
    });
    expect(block).toBeDefined();
    expect(block).not.toMatch(LONE_SURROGATE);
    expect(block).toContain(`${'m'.repeat(358)}…`);
  });

  it('never cuts the whole block through an emoji (maxChars cap)', async () => {
    // The body is capped to maxChars - 80. Put an emoji exactly on that boundary.
    const maxChars = 600;
    const body = 'x'.repeat(40);
    const memories = Array.from({ length: 8 }, (_, i) => ({
      id: `m${i}`,
      content: `${body} ${'😀'.repeat(30)}`,
    }));
    for (let delta = -2; delta <= 2; delta++) {
      const block = await buildAcpPreflightContext({
        taskDescription: 'fix',
        sources: { fetchMemories: async () => memories },
        options: { maxChars: maxChars + delta },
      });
      expect(block).toBeDefined();
      expect(block).not.toMatch(LONE_SURROGATE);
    }
  });
});
