import { describe, expect, it } from 'vitest';
import { renderSessionPanelLines } from '../src/server/terminal-dashboard.js';

/** A lone half of a surrogate pair renders as U+FFFD in the terminal. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('renderSessionPanelLines width truncation', () => {
  it('never cuts an emoji in half when the header title cap lands between its surrogates', () => {
    // With no rows the right-hand header is "0/0 running · 0 agents" (22 chars), so the title is
    // clipped to `width - 22 - 7`. At width 60 that is 31 -> slice(0, 30): the emoji's high half
    // sits at index 29.
    const title = `${'T'.repeat(29)}😀${'x'.repeat(40)}`;
    const lines = renderSessionPanelLines([], { title, width: 60 });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).not.toMatch(LONE_SURROGATE);
    expect(lines[0]).toContain(`${'T'.repeat(29)}…`);
  });
});
