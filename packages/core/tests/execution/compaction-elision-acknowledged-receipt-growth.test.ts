import type { Message } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { eliseAcknowledgedToolResults } from '../../src/execution/compaction-elision.js';
import { estimateMessageTokens, estimateToolResultTokens } from '../../src/utils/token-estimate.js';

/**
 * `eliseAcknowledgedToolResults` elides an acknowledged tool pair when the PAIR
 * exceeds the retention budget, so a small result is eligible whenever its
 * tool_use input is what pushed the pair over. Rewriting such a result into a
 * summarize receipt made it LONGER (a path-heavy listing came back three times
 * bigger) while `saved` — the token delta consumers report — was floored at 0
 * for that block and therefore overstated the pass's real saving.
 *
 * Rule enforced here, matching the tool_use branch in the same function and
 * both branches of `eliseOldToolResults`: a receipt is only written when it is
 * strictly smaller than the block it replaces. The stale-read marker is the one
 * documented exemption — it corrects the model's view of an invalidated read
 * rather than saving tokens.
 */
const pair = (
  id: string,
  result: string,
  input: Record<string, unknown> = {},
  name = 'exec',
): Message[] =>
  [
    { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, name, content: result }] },
  ] as Message[];

function firstResultText(messages: readonly Message[]): string {
  for (const message of messages) {
    if (typeof message.content === 'string') continue;
    for (const block of message.content) {
      if (block.type !== 'tool_result') continue;
      return typeof block.content === 'string' ? block.content : JSON.stringify(block.content);
    }
  }
  return '';
}

const LONG_PATH_DIR = 'src/features/some-rather-long-feature-directory-name/nested/component';
const LONG_PATH_LISTING = [
  `${LONG_PATH_DIR}/with-a-long-descriptive-file-name-one.tsx`,
  `${LONG_PATH_DIR}/with-a-long-descriptive-file-name-two.tsx`,
  `${LONG_PATH_DIR}/with-a-long-descriptive-file-name-three.tsx`,
  `${LONG_PATH_DIR}/with-a-long-descriptive-file-name-four.tsx`,
  `${LONG_PATH_DIR}/with-a-long-descriptive-file-name-five.tsx`,
].join('\n');

describe('eliseAcknowledgedToolResults receipt size', () => {
  it('refuses a tool_result receipt that would grow the block', () => {
    const messages: Message[] = [
      { role: 'user', content: 'list the files' } as Message,
      // The pair is over budget because of the tool_use input; the result itself
      // is small but its path list is exactly what the receipt copies back.
      ...pair(
        'm1',
        LONG_PATH_LISTING,
        { file_path: 'src/a.ts', content: 'x'.repeat(8_000) },
        'bash',
      ),
      { role: 'assistant', content: [{ type: 'text', text: 'consumed' }] } as Message,
    ];

    const beforeTokens = estimateMessageTokens(messages);
    const resultTokensBefore = estimateToolResultTokens(LONG_PATH_LISTING);
    const result = eliseAcknowledgedToolResults(messages, { maxRetainedTokens: 1_000 });

    expect(result.changed).toBe(true);
    // The oversized input is still elided: refusing the result must not disable
    // elision for the pair.
    expect(JSON.stringify(result.messages)).toContain('__elided_tool_input');
    // The original result stays intact because every receipt for it was larger.
    expect(firstResultText(result.messages)).toBe(LONG_PATH_LISTING);
    expect(estimateToolResultTokens(firstResultText(result.messages))).toBeLessThanOrEqual(
      resultTokensBefore,
    );
    // `saved` is the token delta callers report, so it may never exceed reality.
    expect(result.saved).toBeLessThanOrEqual(beforeTokens - estimateMessageTokens(result.messages));
  });

  it('still elides an oversized result and reports the real saving', () => {
    const oversized = 'r'.repeat(9_000);
    const messages: Message[] = [
      { role: 'user', content: 'run it' } as Message,
      ...pair('big', oversized, { path: 'src/big.ts' }),
      { role: 'assistant', content: [{ type: 'text', text: 'consumed' }] } as Message,
    ];

    const beforeTokens = estimateMessageTokens(messages);
    const result = eliseAcknowledgedToolResults(messages, { maxRetainedTokens: 100 });

    expect(result.changed).toBe(true);
    expect(result.elidedResults).toBe(1);
    expect(estimateToolResultTokens(firstResultText(result.messages))).toBeLessThan(
      estimateToolResultTokens(oversized),
    );
    expect(result.saved).toBe(beforeTokens - estimateMessageTokens(result.messages));
  });

  it('still writes the stale-read marker even though the marker is larger', () => {
    const messages: Message[] = [
      { role: 'user', content: 'look' } as Message,
      ...pair('r1', 'const a = 1;', { file_path: 'src/a.ts' }, 'read'),
      ...pair(
        'e1',
        '{"ok":true}',
        { file_path: 'src/a.ts', old_string: 'a', new_string: 'b' },
        'edit',
      ),
      { role: 'assistant', content: [{ type: 'text', text: 'done' }] } as Message,
    ];

    const result = eliseAcknowledgedToolResults(messages, { maxRetainedTokens: 10_000 });
    const wire = JSON.stringify(result.messages);

    expect(result.changed).toBe(true);
    expect(wire).toContain('__stale_read');
    expect(wire).toContain('stale read of src/a.ts');
  });
});
