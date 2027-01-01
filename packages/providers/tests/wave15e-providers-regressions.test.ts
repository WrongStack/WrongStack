import { describe, expect, it } from 'vitest';
import { normalizeOpenAIChatUsage } from '../src/openai-chat-usage.js';
import { anthropicWireFormat } from '../src/presets/anthropic.js';

describe('Wave 15E providers regressions (F1282-F1283)', () => {
  it('F1282: normalizeOpenAIChatUsage falls back when prompt_tokens is null or invalid', () => {
    const res = normalizeOpenAIChatUsage(
      { prompt_tokens: null as unknown as number, total_tokens: 1200, completion_tokens: 200 },
      { input: 500, output: 0 },
    );
    expect(res.input).toBe(1000);
  });

  it('F1283: mergeAnthropicUsage preserves message_start usage when message_delta sends null fields', () => {
    const state = anthropicWireFormat.createStreamState('claude-sonnet-4-5');
    anthropicWireFormat.parseStreamEvent(
      {
        event: 'message_start',
        data: JSON.stringify({
          type: 'message_start',
          message: {
            id: 'm1',
            model: 'claude-sonnet-4-5',
            usage: {
              input_tokens: 1200,
              output_tokens: 10,
              cache_read_input_tokens: 5000,
              cache_creation_input_tokens: 800,
            },
          },
        }),
      },
      state,
    );
    anthropicWireFormat.parseStreamEvent(
      {
        event: 'message_delta',
        data: JSON.stringify({
          type: 'message_delta',
          delta: { stop_reason: 'end_turn' },
          usage: {
            input_tokens: null,
            output_tokens: 45,
            cache_read_input_tokens: null,
            cache_creation_input_tokens: null,
          },
        }),
      },
      state,
    );
    expect(state.usage.input).toBe(1200);
    expect(state.usage.output).toBe(45);
    expect(state.usage.cacheRead).toBe(5000);
    expect(state.usage.cacheWrite).toBe(800);
  });
});
