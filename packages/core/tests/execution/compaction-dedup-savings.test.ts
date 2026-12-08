/**
 * dedupStaleReads savings contract — the stale-read collapse must honor the
 * same rule as the elision writers (eliseOldToolResults / elideMessageToolIo):
 * never rewrite a tool_result into something larger, and report `saved` as the
 * NET token delta consumers see in CompactReport.reductions.
 *
 * Regression: a tiny stale result (a near-empty file read, estimated at the
 * 1-token floor) used to be rewritten into the ~20-token fixed receipt while
 * `saved += tokens` claimed the gross removal as relief — a compaction pass
 * that grew the prompt and overstated savings on every repeated small read.
 */
import type { Message } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { dedupStaleReads } from '../../src/execution/compaction-core.js';
import { estimateToolResultTokens } from '../../src/utils/token-estimate.js';

const readUse = (id: string, path: string): Message =>
  ({
    role: 'assistant',
    content: [{ type: 'tool_use', id, name: 'read', input: { path } }],
  }) as Message;
const readResult = (id: string, content: string): Message =>
  ({ role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] }) as Message;
const text = (role: Message['role'], t: string): Message =>
  ({ role, content: [{ type: 'text', text: t }] }) as Message;

/** Two reads of src/a.ts; the older pair sits before the preserve boundary (4). */
const fixture = (oldContent: string, newContent: string): Message[] => [
  readUse('u1', 'src/a.ts'),
  readResult('u1', oldContent),
  text('user', 'turn 1'),
  text('assistant', 'turn 2'),
  readUse('u2', 'src/a.ts'),
  readResult('u2', newContent),
  text('user', 'turn 3'),
  text('assistant', 'turn 4'),
];
const preserveFromSecondRead = (): number => 4;
const pressure = [{ file: 'src/a.ts', count: 2 }];

const staleResultContent = (messages: Message[]): unknown =>
  (messages[1]?.content as Array<{ content?: unknown }> | undefined)?.[0]?.content;

describe('dedupStaleReads savings contract', () => {
  it('never grows a tiny stale result into the larger fixed receipt', () => {
    const msgs = fixture('x', 'y'); // 1 estimated token vs a ~20-token receipt
    const res = dedupStaleReads(msgs, pressure, { preserveK: 2 }, preserveFromSecondRead);
    expect(staleResultContent(res.messages)).toBe('x');
    expect(res.deduped).toBe(0);
    expect(res.saved).toBe(0);
  });

  it('reports saved as the net delta after the receipt cost, not gross removed tokens', () => {
    const oldContent = 'OLD content of a.ts '.repeat(200);
    const msgs = fixture(oldContent, 'NEW content of a.ts '.repeat(200));
    const res = dedupStaleReads(msgs, pressure, { preserveK: 2 }, preserveFromSecondRead);
    expect(res.deduped).toBe(1);
    const receiptTokens = estimateToolResultTokens(staleResultContent(res.messages));
    expect(receiptTokens).toBeGreaterThan(0);
    expect(res.saved).toBe(estimateToolResultTokens(oldContent) - receiptTokens);
  });

  it('skips a stale result exactly at the receipt cost and collapses one just above it', () => {
    // Derive the production receipt from a collapsed large result.
    const large = dedupStaleReads(
      fixture('OLD content of a.ts '.repeat(200), 'NEW content of a.ts '.repeat(200)),
      pressure,
      { preserveK: 2 },
      preserveFromSecondRead,
    );
    const receipt = String(staleResultContent(large.messages));
    const receiptTokens = estimateToolResultTokens(receipt);

    // Same character count as the receipt → same estimate → must be skipped.
    const atLimit = 'z'.repeat(receipt.length);
    const atRes = dedupStaleReads(
      fixture(atLimit, 'new'),
      pressure,
      { preserveK: 2 },
      preserveFromSecondRead,
    );
    expect(staleResultContent(atRes.messages)).toBe(atLimit);
    expect(atRes.deduped).toBe(0);
    expect(atRes.saved).toBe(0);

    // A few characters above the receipt → strictly smaller rewrite → collapse.
    const aboveLimit = 'z'.repeat(receipt.length + 4);
    expect(estimateToolResultTokens(aboveLimit)).toBeGreaterThan(receiptTokens);
    const aboveRes = dedupStaleReads(
      fixture(aboveLimit, 'new'),
      pressure,
      { preserveK: 2 },
      preserveFromSecondRead,
    );
    expect(aboveRes.deduped).toBe(1);
    expect(aboveRes.saved).toBe(estimateToolResultTokens(aboveLimit) - receiptTokens);
    expect(String(staleResultContent(aboveRes.messages))).toContain('stale read of');
  });

  it('control: a large stale result is still collapsed and the newest kept verbatim', () => {
    const newContent = 'NEW content of a.ts '.repeat(200);
    const msgs = fixture('OLD content of a.ts '.repeat(200), newContent);
    const res = dedupStaleReads(msgs, pressure, { preserveK: 2 }, preserveFromSecondRead);
    expect(res.changed).toBe(true);
    expect(res.deduped).toBe(1);
    expect(res.saved).toBeGreaterThan(0);
    expect(staleResultContent(res.messages)).not.toContain('OLD content');
    const newest = (res.messages[5]?.content as Array<{ content?: unknown }> | undefined)?.[0]
      ?.content;
    expect(newest).toBe(newContent);
  });
});
