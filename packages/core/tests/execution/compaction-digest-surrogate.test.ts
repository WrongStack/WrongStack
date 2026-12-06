import { describe, expect, it } from 'vitest';
import {
  MAX_DIGEST_LOG_CHARS,
  truncateDigest,
} from '../../src/execution/compaction-reporting-support.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('truncateDigest', () => {
  it('leaves a digest that fits untouched', () => {
    const digest = 'short digest 😀';
    expect(truncateDigest(digest)).toBe(digest);
  });

  it('never cuts an emoji in half when the cap lands between its surrogates', () => {
    // The digest is persisted as one JSONL `compaction` line, so a lone surrogate is
    // written as a `\udXXX` escape that strict readers reject.
    const digest = `${'a'.repeat(MAX_DIGEST_LOG_CHARS - 1)}😀${'b'.repeat(50)}`;
    const out = truncateDigest(digest);
    expect(out).not.toMatch(LONE_SURROGATE);
    expect(out.startsWith('a'.repeat(MAX_DIGEST_LOG_CHARS - 1))).toBe(true);
    // The reported omitted count still matches what was actually dropped.
    const kept = out.slice(0, out.indexOf('…'));
    expect(out).toContain(`[+${digest.length - kept.length} chars;`);
    expect(JSON.parse(JSON.stringify({ digest: out })).digest).toBe(out);
  });
});
