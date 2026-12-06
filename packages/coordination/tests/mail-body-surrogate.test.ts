import { describe, expect, it } from 'vitest';
import { buildDelegateSummary } from '../src/delegation/delegation-results.js';
import { capMailBody } from '../src/mailbox-tool.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that strict JSON parsers reject. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('capMailBody (mailbox / mail_inbox body cap)', () => {
  it('leaves a body that fits untouched', () => {
    expect(capMailBody('hello 😀', 2000)).toBe('hello 😀');
  });

  it('never cuts an emoji in half when the 2000-unit cap lands between its surrogates', () => {
    const body = `${'a'.repeat(1999)}😀 and the rest of the message`;
    const out = capMailBody(body, 2000);
    expect(out).not.toMatch(LONE_SURROGATE);
    expect(out).toBe(`${'a'.repeat(1999)}… [truncated]`);
  });

  it('keeps an emoji that ends exactly at the cap', () => {
    const body = `${'a'.repeat(1998)}😀 and the rest`;
    expect(capMailBody(body, 2000)).toBe(`${'a'.repeat(1998)}😀… [truncated]`);
  });
});

describe('buildDelegateSummary preview cap', () => {
  const success = (result: string) =>
    ({
      status: 'success',
      durationMs: 1000,
      iterations: 1,
      toolCalls: 2,
      result,
    }) as never;

  it('never cuts the 120-char preview through an emoji', () => {
    const out = buildDelegateSummary('worker', success(`${'p'.repeat(119)}😀 trailing words`));
    expect(out).not.toMatch(LONE_SURROGATE);
    expect(out).toContain(`— ${'p'.repeat(119)}`);
    expect(out.endsWith('p'.repeat(119))).toBe(true);
  });

  it('keeps a whole emoji that ends exactly at the preview cap', () => {
    const out = buildDelegateSummary('worker', success(`${'p'.repeat(118)}😀 trailing words`));
    expect(out.endsWith(`${'p'.repeat(118)}😀`)).toBe(true);
  });
});
