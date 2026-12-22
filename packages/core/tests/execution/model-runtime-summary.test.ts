import type { ModelRuntimeConfig, Request } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { createModelRuntimeMiddleware } from '../../src/execution/model-runtime.js';

/** Every host installs this middleware; only the CLI leader used to send the summary. */
describe('modelRuntime.reasoning.summary', () => {
  const run = async (
    settings: ModelRuntimeConfig | undefined,
    reasoning?: Request['reasoning'],
  ) => {
    const middleware = createModelRuntimeMiddleware({
      getSettings: () => settings,
      getReasoningConfig: () => undefined,
    });
    const request = { model: 'm', messages: [], maxTokens: 1, ...(reasoning ? { reasoning } : {}) };
    return (await middleware.handler(request as never, async (req) => req)).reasoning;
  };

  it('reaches the request', async () => {
    expect(await run({ reasoning: { summary: 'detailed' } })).toEqual({ summary: 'detailed' });
  });

  it('leaves a summary the request already carries, and adds nothing when unset', async () => {
    expect(await run({ reasoning: { summary: 'detailed' } }, { summary: 'none' })).toEqual({
      summary: 'none',
    });
    expect(await run({ reasoning: { mode: 'auto' } })).toBeUndefined();
  });
});
