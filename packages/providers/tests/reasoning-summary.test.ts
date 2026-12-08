import { describe, expect, it } from 'vitest';
import { buildCodexRequestBody } from '../src/openai-codex-body.js';
import { OpenAIResponsesProvider } from '../src/openai-responses.js';

describe('configurable reasoning.summary (auto | concise | detailed | none)', () => {
  it('applies summary mode on OpenAI Codex requests and omits summary when none', () => {
    const baseOpts: Parameters<typeof buildCodexRequestBody>[1] = {
      capabilities: undefined,
      policy: undefined,
      includeReasoning: false,
      configuredReasoningEffort: undefined,
      reasoningEffort: 'medium',
      textVerbosity: 'medium',
    };

    const concise = buildCodexRequestBody(
      {
        model: 'gpt-5-codex',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: { effort: 'high', summary: 'concise' },
      },
      baseOpts,
    );
    expect(concise['reasoning']).toEqual({ effort: 'high', summary: 'concise' });

    const detailed = buildCodexRequestBody(
      {
        model: 'gpt-5-codex',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: { effort: 'high', summary: 'detailed' },
      },
      baseOpts,
    );
    expect(detailed['reasoning']).toEqual({ effort: 'high', summary: 'detailed' });

    const none = buildCodexRequestBody(
      {
        model: 'gpt-5-codex',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: { effort: 'high', summary: 'none' },
      },
      baseOpts,
    );
    expect(none['reasoning']).toEqual({ effort: 'high' });
  });

  it('applies summary mode on OpenAI Responses requests and omits summary when none', () => {
    const provider = new OpenAIResponsesProvider({
      id: 'openai',
      apiKey: 'sk-test',
      baseUrl: 'https://api.openai.com/v1',
    });
    const buildBody = (
      provider as unknown as {
        buildBody: (
          req: unknown,
          ctx: { capabilities: Record<string, unknown> },
        ) => Record<string, unknown>;
      }
    ).buildBody.bind(provider);

    const ctx = { capabilities: {} };
    const detailed = buildBody(
      {
        model: 'o3',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: { effort: 'medium', summary: 'detailed' },
      },
      ctx,
    );
    expect(detailed['reasoning']).toEqual({ effort: 'medium', summary: 'detailed' });

    const none = buildBody(
      {
        model: 'o3',
        messages: [{ role: 'user', content: 'hi' }],
        reasoning: { effort: 'medium', summary: 'none' },
      },
      ctx,
    );
    expect(none['reasoning']).toEqual({ effort: 'medium' });
  });
});
