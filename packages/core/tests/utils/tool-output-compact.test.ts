import { describe, expect, it } from 'vitest';
import { clipInline, compactDiff } from '../../src/utils/tool-output-compact.js';

const hasLoneSurrogate = (s: string): boolean =>
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

describe('clipInline', () => {
  it('returns short text collapsed and unchanged otherwise', () => {
    expect(clipInline('a \n  b')).toBe('a b');
  });

  it('truncates long ASCII with a length marker', () => {
    const out = clipInline('a'.repeat(500));
    expect(out).toBe(`${'a'.repeat(225)}...(500 chars)`);
  });

  it('never cuts an emoji in half at the truncation point', () => {
    // max 240 - 15 = 225 is odd, so the cut falls between the halves of a pair.
    for (const text of ['😀'.repeat(300), `a${'😀'.repeat(300)}`]) {
      const out = clipInline(text);
      expect(hasLoneSurrogate(out)).toBe(false);
      expect(out.endsWith(`...(${text.length} chars)`)).toBe(true);
    }
  });

  it('never exceeds the requested max when the length marker grows past 15 chars', () => {
    for (const length of [10_000, 100_000, 1_000_000]) {
      const out = clipInline('a'.repeat(length));
      expect(out.length).toBeLessThanOrEqual(240);
      expect(out.endsWith(`...(${length} chars)`)).toBe(true);
    }
  });
});

const DIFF_BODY_LINES = 270;

/** A one-file unified diff long enough to take compactDiff's abbreviated path. */
function oneFileDiff(filePath: string): string {
  const body = Array.from({ length: DIFF_BODY_LINES }, (_, index) => `+line${index + 1}`);
  return [
    `diff --git a/${filePath} b/${filePath}`,
    'index 1111111..2222222 100644',
    `--- a/${filePath}`,
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${DIFF_BODY_LINES} @@`,
    ...body,
    '',
  ].join('\n');
}

function reportedFileCount(diff: string): number {
  const match = /files=(\d+)/.exec(compactDiff(diff));
  if (!match) throw new Error('compactDiff did not report a files= field');
  return Number(match[1]);
}

describe('compactDiff file count', () => {
  it('collapses the two spellings of one file into a single entry', () => {
    expect(reportedFileCount(oneFileDiff('src/only.ts'))).toBe(1);
    expect(reportedFileCount(oneFileDiff('packages/core/src/index.ts'))).toBe(1);
  });

  it('does not strip a real top-level a/ or b/ directory from the diff --git path', () => {
    // The `diff --git` capture is already the bare path, so stripping a second
    // leading `a/`/`b/` split one file into two entries (`a/x.ts` → `x.ts` from
    // the header line, `a/x.ts` from the `--- ` line).
    expect(reportedFileCount(oneFileDiff('a/x.ts'))).toBe(1);
    expect(reportedFileCount(oneFileDiff('b/x.ts'))).toBe(1);
  });

  it('counts distinct a/ and b/ files separately instead of colliding them', () => {
    const twoFiles = [oneFileDiff('a/x.ts'), oneFileDiff('b/x.ts')].join('\n');
    expect(reportedFileCount(twoFiles)).toBe(2);
  });
});
