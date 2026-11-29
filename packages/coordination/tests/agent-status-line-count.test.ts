import { describe, expect, it } from 'vitest';
import { addToolActivity, completedToolReceipt } from '../src/agent-status-helpers.js';

/**
 * A trailing newline TERMINATES the last line; it does not add one. The receipt
 * line counts feed `linesWritten`/`linesAdded`/`linesRemoved`, so counting the
 * phantom `split` element over-reported every write/edit whose content ends with
 * a newline (nearly all of them) by one line. Same rule as `read`'s
 * `total_lines` and `sizeSignals`' shell line count.
 */
const receiptFor = (name: string, input: Record<string, unknown>) =>
  completedToolReceipt({ name, input } as never);

describe('status receipts count real lines', () => {
  it('does not count the phantom line for written content ending with a newline', () => {
    const receipt = receiptFor('write', { path: 'a.ts', content: 'l1\nl2\n' });
    expect(receipt.inputLines).toBe(2);
    expect(addToolActivity(undefined, receipt).linesWritten).toBe(2);
  });

  it('counts a single terminated line as one line', () => {
    expect(receiptFor('write', { path: 'a.ts', content: 'only line\n' }).inputLines).toBe(1);
    expect(receiptFor('write', { path: 'a.ts', content: '\n' }).inputLines).toBe(1);
  });

  it('counts CRLF content by its real line count', () => {
    expect(receiptFor('write', { path: 'a.ts', content: 'a\r\nb\r\n' }).inputLines).toBe(2);
  });

  it('counts both sides of an edit without the phantom line', () => {
    const receipt = receiptFor('edit', {
      path: 'a.ts',
      old_string: 'o1\no2\n',
      new_string: 'n1\nn2\n',
    });
    expect(receipt.oldLines).toBe(2);
    expect(receipt.newLines).toBe(2);
    const totals = addToolActivity(undefined, receipt);
    expect(totals.linesAdded).toBe(2);
    expect(totals.linesRemoved).toBe(2);
  });

  it('keeps the count for content without a trailing newline and for empty content', () => {
    expect(receiptFor('write', { path: 'a.ts', content: 'l1\nl2' }).inputLines).toBe(2);
    expect(receiptFor('write', { path: 'a.ts', content: '' }).inputLines).toBe(0);
  });
});
