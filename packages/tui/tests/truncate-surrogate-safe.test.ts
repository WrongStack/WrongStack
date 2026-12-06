import { describe, expect, it } from 'vitest';
import { truncateShellCommandWarningCommand } from '../src/components/shell-command-warning.js';
import { trunc as truncSidebar } from '../src/components/sidebar-presentation.js';
import { truncate as truncateDraft } from '../src/components/user-input-draft.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that renders as U+FFFD and fails strict JSON. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

// The cap lands between the halves of the emoji at index 3/4: "ab" + 😀 (2 units) + "cd".
const text = `ab😀cdef`;

describe('truncation helpers never split a surrogate pair', () => {
  const cases: Array<[string, (value: string, max: number) => string]> = [
    ['user-input-draft truncate', truncateDraft],
    ['sidebar trunc', truncSidebar],
    ['shell-command-warning truncate', truncateShellCommandWarningCommand],
  ];

  for (const [name, fn] of cases) {
    it(`${name}: drops the straddling emoji whole`, () => {
      // slice(0, 3) would keep "ab" + the high half of 😀.
      const out = fn(text, 4);
      expect(out).not.toMatch(LONE_SURROGATE);
      expect(out).toBe('ab…');
    });

    it(`${name}: keeps an emoji that fits and leaves short text alone`, () => {
      expect(fn(text, 5)).toBe('ab😀…');
      expect(fn('short', 10)).toBe('short');
    });
  }
});
