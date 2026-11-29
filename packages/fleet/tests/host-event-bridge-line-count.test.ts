import { describe, expect, it } from 'vitest';
import { compactBridgeToolInput } from '../src/host-event-bridge.js';

/**
 * The host bridge forwards the same receipt line counts the status tracker
 * derives, so it follows the same rule: a trailing newline terminates the last
 * line rather than adding an empty one.
 */
const compact = (input: unknown): Record<string, unknown> =>
  compactBridgeToolInput(input) as Record<string, unknown>;

describe('host event bridge receipt line counts', () => {
  it('does not count the phantom line for content ending with a newline', () => {
    expect(compact({ path: 'a.ts', content: 'l1\nl2\n' }).inputLines).toBe(2);
  });

  it('counts the new side of an edit without the phantom line', () => {
    const result = compact({ path: 'a.ts', old_string: 'o1\n', new_string: 'n1\nn2\n' });
    expect(result.oldLines).toBe(1);
    expect(result.newLines).toBe(2);
  });

  it('keeps counts for content without a trailing newline and for CRLF', () => {
    expect(compact({ path: 'a.ts', content: 'l1\nl2' }).inputLines).toBe(2);
    expect(compact({ path: 'a.ts', content: 'a\r\nb\r\n' }).inputLines).toBe(2);
  });
});
