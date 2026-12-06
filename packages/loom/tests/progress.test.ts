import { describe, expect, it } from 'vitest';
import { summarizeProgress } from '../src/agent/progress.js';

describe('live progress summariser', () => {
  it('turns assistant text and tool use into short lines', () => {
    expect(
      summarizeProgress({
        type: 'assistant',
        message: { content: [{ type: 'text', text: '  Looking at the parser  ' }] },
      }),
    ).toEqual([{ kind: 'text', text: 'Looking at the parser' }]);

    expect(
      summarizeProgress({
        type: 'assistant',
        message: { content: [{ type: 'tool_use', name: 'read', input: { path: 'src/a.ts' } }] },
      }),
    ).toEqual([{ kind: 'tool', name: 'read', text: '{"path":"src/a.ts"}' }]);
  });

  it('summarises tool results and caps large values', () => {
    expect(
      summarizeProgress({
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              is_error: true,
              content: [{ type: 'text', text: 'permission denied' }],
            },
          ],
        },
      }),
    ).toEqual([{ kind: 'tool_result', ok: false, text: 'permission denied' }]);

    const huge = 'x'.repeat(2_000);
    const [line] = summarizeProgress({
      type: 'assistant',
      message: { content: [{ type: 'text', text: huge }] },
    });
    expect(line?.kind).toBe('text');
    expect(line?.text.length).toBe(400);
    expect(line?.text.endsWith('…')).toBe(true);
  });

  it('ignores deltas and reports the child result', () => {
    expect(summarizeProgress({ type: 'stream_event', event: { delta: { text: 'x' } } })).toEqual(
      [],
    );
    expect(summarizeProgress({ type: 'result', status: 'done' })).toEqual([
      { kind: 'result', text: 'done' },
    ]);
  });
});
