import { describe, expect, it } from 'vitest';
import { OpenAICompatibleProvider } from '../src/openai-compatible.js';

describe('OpenAI-compatible tool call ID replay', () => {
  it.each([
    { length: 40, preserve: false, verbatim: true },
    { length: 41, preserve: false, verbatim: false },
    { length: 41, preserve: true, verbatim: true },
  ])(
    'replays $length characters with preserveToolCallIds=$preserve',
    async ({ length, preserve, verbatim }) => {
      const id = 'call_'.padEnd(length, 'a');
      const requests: string[] = [];
      const provider = new OpenAICompatibleProvider({
        id: 'compat',
        baseUrl: 'https://compat.invalid/v1',
        apiKey: 'fixture',
        quirks: { preserveToolCallIds: preserve },
        fetchImpl: async (_, init) => {
          requests.push(String(init?.body));
          return new Response(
            'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
          );
        },
      });
      await provider.complete(
        {
          model: 'm',
          messages: [
            { role: 'assistant', content: [{ type: 'tool_use', id, name: 'read', input: {} }] },
            { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
          ],
        },
        { signal: new AbortController().signal },
      );
      expect(requests).toHaveLength(1);
      const { messages } = JSON.parse(requests[0] ?? '{}');
      const callId = messages[0].tool_calls[0].id;
      expect(messages[1].tool_call_id).toBe(callId);
      if (verbatim) expect(callId).toBe(id);
      else expect(callId).toMatch(/^.{1,40}$/);
    },
  );
});
