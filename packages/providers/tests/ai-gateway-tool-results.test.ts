import { describe, expect, it } from 'vitest';
import { convertMessages } from '../src/ai-gateway.js';

describe('AI Gateway tool result names', () => {
  it('matches unnamed results to parallel calls by ID, including errors in reverse order', () => {
    const messages = convertMessages([
      {
        role: 'assistant',
        content: [
          { type: 'tool_use', id: 'a', name: 'read', input: { path: 'a.txt' } },
          { type: 'tool_use', id: 'b', name: 'search', input: { query: 'hello' } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'b', content: 'missing', is_error: true },
          { type: 'tool_result', tool_use_id: 'a', content: 'hello' },
        ],
      },
    ]);
    expect(messages[1]).toEqual({
      role: 'tool',
      content: [
        {
          type: 'tool-result',
          toolCallId: 'b',
          toolName: 'search',
          output: { type: 'error-text', value: 'missing' },
        },
        {
          type: 'tool-result',
          toolCallId: 'a',
          toolName: 'read',
          output: { type: 'text', value: 'hello' },
        },
      ],
    });
  });

  it('preserves explicit names and does not infer a name from a later call', () => {
    const messages = convertMessages([
      { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'read', input: {} }] },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'a', name: 'explicit', content: 'ok' },
          { type: 'tool_result', tool_use_id: 'b', content: 'orphan' },
        ],
      },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'b', name: 'search', input: {} }] },
    ]);
    expect(messages[1]?.content).toMatchObject([
      { toolCallId: 'a', toolName: 'explicit' },
      { toolCallId: 'b', toolName: 'unknown_tool' },
    ]);
  });
});
