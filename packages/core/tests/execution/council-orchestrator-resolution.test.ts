import type { Config } from '@wrongstack/contracts/types/config';
import type { CouncilLLMCaller } from '@wrongstack/contracts/types/council';
import type { OneShotLLMInput, OneShotLLMResult } from '@wrongstack/contracts/types/one-shot-llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FallbackProfileManager } from '../../src/core/fallback-profile-manager.js';
import { COUNCIL_REFUSE_OPTION_ID } from '../../src/execution/council-brain.js';
import {
  CouncilOrchestrator,
  DEFAULT_COUNCIL_MAX_CONCURRENCY,
  MAX_COUNCIL_CONCURRENCY,
} from '../../src/execution/council-orchestrator.js';
import { makeCaller, makeOrchestrator, ok, QUESTION } from './council-orchestrator-fixture.js';

describe('CouncilOrchestrator', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  it('treats formatting-only stance differences as agreement when judge-less', async () => {
    const profile = {
      id: 'open-formatting-agreement',
      name: 'Open Formatting Agreement',
      description: '',
      seats: [
        { id: 'executor', persona: 'executor' },
        { id: 'auditor', persona: 'auditor' },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"stance":"Yes."}'],
        ['auditor', '{"stance":"yes"}'],
      ]),
    });
    const result = await orchestrator.ask({
      question: 'Proceed?',
      profile,
    });

    // Casing/punctuation differences normalize to agreement — the panel
    // decides (returning the raw first stance, per divergentStances'
    // "winning stance is still returned raw" contract) instead of escalating.
    expect(result).toMatchObject({
      status: 'decided',
      resolution: 'first_stance',
      answer: 'Yes.',
      judgeUsed: false,
    });
  });

  it('returns the synthesized judge answer for optionless tie questions', async () => {
    const profile = {
      id: 'open-tie-judge',
      name: 'Open Tie Judge',
      description: '',
      seats: [
        { id: 'executor', persona: 'executor' },
        { id: 'auditor', persona: 'auditor' },
        { id: 'maintainer', persona: 'maintainer' },
      ],
      judge: { role: 'reviewer' },
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"stance":"proceed"}'],
        ['auditor', '{"stance":"hold"}'],
        ['maintainer', '{"stance":"proceed"}'],
      ]),
      judgeResponse: '{"answer":"proceed cautiously","rationale":"weighted evidence"}',
    });
    const result = await orchestrator.ask({
      question: 'Should we proceed?',
      profile,
    });

    expect(result).toMatchObject({
      status: 'decided',
      resolution: 'judge',
      answer: 'proceed cautiously',
      judgeUsed: true,
    });
    expect(result.reason).toContain('weighted evidence');
  });

  it('caps total concurrent voter calls at the configured maxConcurrency', async () => {
    let inFlight = 0;
    let peak = 0;
    const profile = {
      id: 'concurrency-cap-four',
      name: 'Concurrency Cap',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
        { id: 'c', persona: 'maintainer' },
        { id: 'd', persona: 'user-advocate' },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const caller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        if (input.userPrompt?.includes('<council-ballots>')) return ok('{"answer":"go"}', input);
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 20));
        inFlight -= 1;
        return ok('{"stance":"proceed"}', input);
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 2 });
    const before = Date.now();
    const result = await orchestrator.ask({ question: 'Go?', profile });
    expect(Date.now() - before).toBeGreaterThanOrEqual(20);
    expect(peak).toBeLessThanOrEqual(2);
    expect(result.usage.calls).toBeGreaterThan(0);
  });

  it('rejects invalid maxConcurrency at construction', () => {
    expect(() => new CouncilOrchestrator({ caller: noopCaller(), maxConcurrency: 0 })).toThrow(
      /maxConcurrency/,
    );
    expect(() => new CouncilOrchestrator({ caller: noopCaller(), maxConcurrency: 999 })).toThrow(
      /maxConcurrency/,
    );
    expect(DEFAULT_COUNCIL_MAX_CONCURRENCY).toBeLessThanOrEqual(MAX_COUNCIL_CONCURRENCY);
  });

  it('throws on collision between caller option and the synthetic refusal id', async () => {
    const { orchestrator } = makeOrchestrator({ voterResponses: new Map() });
    await expect(
      orchestrator.ask({
        ...QUESTION,
        options: [...QUESTION.options!, { id: COUNCIL_REFUSE_OPTION_ID, label: 'Refuse' }],
      }),
    ).rejects.toThrow(/reserved/);
  });

  it('preserves the configured refusal id through resolution', async () => {
    const profile = {
      id: 'refusal-custom-three',
      name: 'Custom Refusal',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
        { id: 'c', persona: 'maintainer' },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { caller, log } = makeCaller({
      voterResponses: new Map([
        ['a', '{"optionId":"custom_refuse"}'],
        ['b', '{"optionId":"custom_refuse"}'],
        ['c', '{"optionId":"merge"}'],
      ]),
    });
    const orchestrator = new CouncilOrchestrator({
      caller,
      maxConcurrency: 2,
      refusalOptionId: 'custom_refuse',
    });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile,
    });

    expect(result.status).toBe('denied');
    expect(result.optionId).toBe('custom_refuse');
    expect(result.resolution).toBe('refusal');
    expect(log.judgeCalls).toEqual([]);
  });

  it('pre-resolves fallbackProfile through the injected FallbackProfileManager', async () => {
    const cfg = {
      provider: 'primary',
      model: 'p-model',
      providers: {
        primary: { type: 'test', apiKey: 'sk-1', models: ['p-model', 'fb-model'] },
        fallback: { type: 'test', apiKey: 'sk-2', models: ['fb-model'] },
      },
      fallbackProfiles: {
        'safe-fb': ['fallback/fb-model'],
      },
    } as unknown as Config;
    const mgr = new FallbackProfileManager(cfg);
    let captured: OneShotLLMInput | undefined;
    const capturing: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        captured = input;
        return ok('{"optionId":"merge"}', input);
      },
    };
    const orch = new CouncilOrchestrator({
      caller: capturing,
      fallbackProfileManager: mgr,
      maxConcurrency: 1,
    });
    const profile = {
      id: 'fallback-profile-seat',
      name: 'Fallback Profile Seat',
      description: '',
      seats: [
        {
          id: 'a',
          persona: 'executor',
          target: { providerId: 'primary', model: 'p-model', fallbackProfile: 'safe-fb' },
        },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const result = await orch.ask({ ...QUESTION, profile });
    expect(result.status).toBe('decided');
    // The seat target's named profile was resolved to its chain and handed to
    // the caller as explicit fallbackModels — not left as a profile name.
    expect(captured?.fallbackModels).toEqual(['fallback/fb-model']);
  });
});
function noopCaller(): CouncilLLMCaller {
  return {
    async call(): Promise<OneShotLLMResult> {
      return ok('{"stance":"go"}', {} as OneShotLLMInput);
    },
  };
}
