import type { CouncilLLMCaller, CouncilProfileConfig } from '@wrongstack/contracts/types/council';
import type { OneShotLLMInput, OneShotLLMResult } from '@wrongstack/contracts/types/one-shot-llm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COUNCIL_REFUSE_OPTION_ID } from '../../src/execution/council-brain.js';
import { CouncilOrchestrator } from '../../src/execution/council-orchestrator.js';
import { DEFAULT_COUNCIL_PROFILE_REGISTRY } from '../../src/execution/council-profiles.js';
import { makeCaller, makeOrchestrator, QUESTION } from './council-orchestrator-fixture.js';

describe('CouncilOrchestrator', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  it('settles cancellation even when a caller ignores the signal forever', async () => {
    const controller = new AbortController();
    const caller: CouncilLLMCaller = { call: vi.fn(() => new Promise<OneShotLLMResult>(() => {})) };
    const orchestrator = new CouncilOrchestrator({ caller });
    const pending = orchestrator.ask({ ...QUESTION, signal: controller.signal });
    controller.abort();
    const result = await pending;
    expect(result.status).toBe('cancelled');
    expect(result.votes.every((vote) => vote.status === 'cancelled')).toBe(true);
  }, 1_000);

  it('enforces per-call budgets even when the caller never settles', async () => {
    const caller: CouncilLLMCaller = { call: vi.fn(() => new Promise<OneShotLLMResult>(() => {})) };
    const orchestrator = new CouncilOrchestrator({ caller });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile: {
        ...DEFAULT_COUNCIL_PROFILE_REGISTRY.require('balanced'),
        deliberationRounds: 1,
        perCallTimeoutMs: 10,
        overallTimeoutMs: 100,
      },
    });
    expect(result.status).not.toBe('decided');
    expect(result.votes.every((vote) => vote.status === 'failed')).toBe(true);
    expect(result.votes.every((vote) => vote.error?.includes('call timeout'))).toBe(true);
    expect(result.usage.calls).toBe(3);
  }, 1_000);

  it('preserves all rounds for divergent open stances without a judge', async () => {
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"stance":"Ship"}'],
        ['skeptic', '{"stance":"Wait"}'],
        ['auditor', '{"stance":"Ship"}'],
      ]),
    });
    const result = await orchestrator.ask({
      question: 'What next?',
      profile: {
        ...DEFAULT_COUNCIL_PROFILE_REGISTRY.require('balanced'),
        judge: false,
      },
    });
    expect(result.status).toBe('abstained');
    expect(result.roundVotes).toHaveLength(2);
    expect(result.rounds).toBe(2);
  });

  it('returns a decided result when the weighted majority exceeds the approval threshold', async () => {
    const profile = DEFAULT_COUNCIL_PROFILE_REGISTRY.require('balanced');
    const { orchestrator, log } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"optionId":"merge","rationale":"safe to land"}'],
        ['skeptic', '{"optionId":"hold","rationale":"needs another pass"}'],
        ['auditor', '{"optionId":"merge","rationale":"low risk"}'],
      ]),
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result).toMatchObject({
      status: 'decided',
      optionId: 'merge',
      answer: 'Merge it',
      resolution: 'majority',
      configuredSeatCount: profile.seats.length,
      validVoteCount: 3,
      judgeUsed: false,
    });
    // Two deliberation rounds x three seats: deliberation is linear in cost.
    expect(result.rounds).toBe(2);
    expect(result.usage).toMatchObject({
      calls: 6,
      inputTokens: 60,
      outputTokens: 30,
      totalTokens: 90,
    });
    expect(result.usage.durationMs).toBeGreaterThanOrEqual(0);
    // `votes` is the TALLIED round; every round is retained on `roundVotes`.
    expect(result.votes.filter((vote) => vote.status === 'valid')).toHaveLength(3);
    expect(result.roundVotes).toHaveLength(2);
    expect(result.roundVotes[0]?.every((vote) => vote.round === 1)).toBe(true);
    expect(result.roundVotes[1]).toEqual(result.votes);
    expect(log.judgeCalls).toEqual([]);
  });

  it('re-resolves a reused ad-hoc profile after the caller mutates it', async () => {
    const profile: CouncilProfileConfig = {
      id: 'mutable-profile',
      seats: [{ id: 'executor', persona: 'executor' }],
      judge: false,
    };
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"optionId":"merge"}'],
        ['auditor', '{"optionId":"merge"}'],
      ]),
    });

    const first = await orchestrator.ask({ ...QUESTION, profile });
    expect(first.configuredSeatCount).toBe(1);

    (profile.seats as Array<CouncilProfileConfig['seats'][number]>).push({
      id: 'auditor',
      persona: 'auditor',
    });
    const second = await orchestrator.ask({ ...QUESTION, profile });
    expect(second.configuredSeatCount).toBe(2);
  });

  it('rejects when a veto seat refuses', async () => {
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"optionId":"merge"}'],
        ['skeptic', JSON.stringify({ optionId: COUNCIL_REFUSE_OPTION_ID, rationale: 'unsafe' })],
        ['auditor', '{"optionId":"merge"}'],
      ]),
    });
    const result = await orchestrator.ask(QUESTION);

    expect(result.status).toBe('denied');
    expect(result.optionId).toBe(COUNCIL_REFUSE_OPTION_ID);
    expect(result.resolution).toBe('veto');
    expect(result.reason).toMatch(/veto/i);
  });

  it('reports refusal when the refusal option wins without a veto', async () => {
    const profile = {
      id: 'no-veto-three',
      name: 'No Veto',
      description: '',
      seats: [
        { id: 'executor', persona: 'executor' },
        { id: 'auditor', persona: 'auditor' },
        { id: 'maintainer', persona: 'maintainer' },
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
        ['executor', JSON.stringify({ optionId: COUNCIL_REFUSE_OPTION_ID, rationale: 'no' })],
        ['auditor', JSON.stringify({ optionId: COUNCIL_REFUSE_OPTION_ID, rationale: 'no' })],
        ['maintainer', '{"optionId":"merge"}'],
      ]),
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('denied');
    expect(result.optionId).toBe(COUNCIL_REFUSE_OPTION_ID);
    expect(result.resolution).toBe('refusal');
  });

  it('routes ties through the judge and respects the judge verdict', async () => {
    const profile = {
      id: 'judge-tie-four',
      name: 'Judge Tie',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
        { id: 'c', persona: 'maintainer' },
        { id: 'd', persona: 'user-advocate' },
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
    const { orchestrator, log } = makeOrchestrator({
      voterResponses: new Map([
        ['a', '{"optionId":"merge"}'],
        ['b', '{"optionId":"merge"}'],
        ['c', '{"optionId":"hold"}'],
        ['d', '{"optionId":"hold"}'],
      ]),
      judgeResponse: '{"optionId":"hold","rationale":"safer to wait"}',
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('decided');
    expect(result.optionId).toBe('hold');
    expect(result.resolution).toBe('judge');
    expect(result.judgeUsed).toBe(true);
    expect(log.judgeCalls).toHaveLength(1);
  });

  it('returns judge denial as a denied verdict', async () => {
    const profile = {
      id: 'judge-deny-three',
      name: 'Judge Deny',
      description: '',
      seats: [
        { id: 'executor', persona: 'executor' },
        { id: 'auditor', persona: 'auditor' },
        { id: 'maintainer', persona: 'maintainer' },
      ],
      judge: { role: 'reviewer' },
      quorumFraction: 0.5,
      approvalFraction: 0.9,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['executor', '{"optionId":"merge"}'],
        ['auditor', '{"optionId":"hold"}'],
        ['maintainer', '{"optionId":"hold"}'],
      ]),
      judgeResponse: JSON.stringify({
        optionId: COUNCIL_REFUSE_OPTION_ID,
        rationale: 'none acceptable',
      }),
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('denied');
    expect(result.optionId).toBe(COUNCIL_REFUSE_OPTION_ID);
    expect(result.resolution).toBe('judge');
    expect(result.reason).toContain('none acceptable');
  });

  it('abstains when the judge is needed but unavailable, even with profile.judge enabled', async () => {
    const profile = {
      id: 'judge-unavailable-four',
      name: 'Judge Unavailable',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
        { id: 'c', persona: 'maintainer' },
        { id: 'd', persona: 'user-advocate' },
      ],
      judge: { role: 'reviewer' },
      quorumFraction: 0.5,
      approvalFraction: 0.9,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['a', '{"optionId":"merge"}'],
        ['b', '{"optionId":"merge"}'],
        ['c', '{"optionId":"hold"}'],
        ['d', '{"optionId":"hold"}'],
      ]),
      judgeError: 'judge unavailable',
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('abstained');
    expect(result.errors).toEqual(expect.arrayContaining([expect.stringContaining('judge')]));
  });

  it('abstains when the judge is required but the profile has none', async () => {
    const profile = {
      id: 'no-judge-tie',
      name: 'No Judge Tie',
      description: '',
      seats: [
        { id: 'executor', persona: 'executor' },
        { id: 'auditor', persona: 'auditor' },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.9,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { caller, log } = makeCaller({
      voterResponses: new Map([
        ['executor', '{"optionId":"merge"}'],
        ['auditor', '{"optionId":"hold"}'],
      ]),
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 2 });

    const result = await orchestrator.ask({ ...QUESTION, profile });
    expect(result.status).toBe('abstained');
    expect(result.resolution).toBe('none');
    expect(log.judgeCalls).toEqual([]);
  });

  it('treats a refusal id collision as an error before any seat runs', async () => {
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map(),
    });

    await expect(
      orchestrator.ask({
        ...QUESTION,
        options: [...QUESTION.options!, { id: COUNCIL_REFUSE_OPTION_ID, label: 'Refuse' }],
      }),
    ).rejects.toThrow(/reserved/);
  });

  it('cancels quickly when the call signal is already aborted', async () => {
    const profile = {
      id: 'cancel-fast',
      name: 'Cancel',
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
    const { orchestrator } = makeOrchestrator({ voterResponses: new Map() });
    const controller = new AbortController();
    controller.abort();
    const result = await orchestrator.ask({ ...QUESTION, profile, signal: controller.signal });

    expect(result.status).toBe('cancelled');
    expect(result.votes.every((vote) => vote.status === 'cancelled')).toBe(true);
    expect(result.usage.calls).toBe(0);
  });

  it('emits a distinctness warning when seats converge on a single serving target', async () => {
    const profile = {
      id: 'distinctness-tight',
      name: 'Distinctness Tight',
      description: '',
      seats: [
        { id: 'a', persona: 'executor', target: { providerId: 'p' } },
        { id: 'b', persona: 'auditor', target: { providerId: 'q' } },
        { id: 'c', persona: 'maintainer', target: { providerId: 'p' } },
        { id: 'd', persona: 'user-advocate', target: { providerId: 'p' } },
      ],
      judge: { role: 'reviewer' },
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'provider' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterResponses: new Map([
        ['a', '{"optionId":"merge"}'],
        ['b', '{"optionId":"hold"}'],
        ['c', '{"optionId":"merge"}'],
        ['d', '{"optionId":"merge"}'],
      ]),
      judgeResponse: '{"optionId":"merge"}',
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/distinctness policy "provider" was not met/i),
      ]),
    );
  });

  it('still warns for a half-dead panel whose surviving votes share one target', async () => {
    const profile = {
      id: 'half-dead-correlated',
      name: 'Half Dead Correlated',
      description: '',
      seats: [
        { id: 'a', persona: 'executor', target: { providerId: 'p1' } },
        { id: 'b', persona: 'auditor', target: { providerId: 'p1' } },
        { id: 'c', persona: 'maintainer', target: { providerId: 'p1' } },
        { id: 'd', persona: 'user-advocate', target: { providerId: 'p1' } },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'provider' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const { orchestrator } = makeOrchestrator({
      voterErrors: new Map([
        ['a', 'down'],
        ['b', 'down'],
      ]),
      voterResponses: new Map([
        ['c', '{"optionId":"merge"}'],
        ['d', '{"optionId":"merge"}'],
      ]),
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    // The failed seats must not shrink the comparison out of existence: the
    // two survivors were both served by p1, so the panel is flagged even
    // though half its seats died.
    expect(result.status).toBe('decided');
    expect(result.warnings).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/distinctness policy "provider" was not met/i),
      ]),
    );
    expect(result.warnings?.join(' ')).toContain('1 distinct target(s) served 2 valid vote(s)');
  });

  it('does not judge distinctness from votes that lack a serving target', async () => {
    const noTargetCaller: CouncilLLMCaller = {
      async call(_input: OneShotLLMInput): Promise<OneShotLLMResult> {
        return {
          text: '{"optionId":"merge"}',
          model: '',
          provider: '',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
        };
      },
    };
    const profile = {
      id: 'no-attribution',
      name: 'No Attribution',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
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
    const orchestrator = new CouncilOrchestrator({ caller: noTargetCaller, maxConcurrency: 2 });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('decided');
    // Votes with no provider/model can neither demonstrate nor refute
    // diversity — the 'model'-mode template must not conjure a warning from
    // the '/' sentinel.
    expect(result.warnings).toBeUndefined();
    expect(result.distinctTargetCount).toBe(0);
  });

  it('drops model-only votes from the provider-mode distinctness count', async () => {
    // Regression for the provider-mode key bug: a valid vote reporting a
    // model but no provider must not produce an `undefined` key that a Set
    // counts as a distinct target (which would inflate distinctTargetCount
    // and suppress the correlation warning).
    const partialTargetCaller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        const seatMatch = /Seat id: ([a-z0-9-]+)/.exec(input.userPrompt ?? '');
        const seatId = seatMatch?.[1] ?? 'unknown';
        return {
          text: '{"optionId":"merge"}',
          // Seat 'a' reports a provider; seat 'b' reports model-only.
          model: 'gpt-5',
          provider: seatId === 'a' ? 'openai' : '',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
        };
      },
    };
    const profile = {
      id: 'provider-mode-partial',
      name: 'Provider Mode Partial',
      description: '',
      seats: [
        { id: 'a', persona: 'executor', target: { providerId: 'openai' } },
        { id: 'b', persona: 'auditor', target: { providerId: 'openai' } },
      ],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'provider' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const orchestrator = new CouncilOrchestrator({
      caller: partialTargetCaller,
      maxConcurrency: 2,
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('decided');
    // Only the vote WITH a provider counts toward provider diversity.
    expect(result.distinctTargetCount).toBe(1);
    expect(result.warnings).toBeUndefined();
  });

  it('abstains when optionless stances diverge and no judge is configured', async () => {
    const profile = {
      id: 'open-no-judge',
      name: 'Open No Judge',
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
        ['executor', '{"stance":"continue, evidence is solid."}'],
        ['auditor', '{"stance":"hold, wait for benchmarks."}'],
      ]),
    });
    const result = await orchestrator.ask({
      question: 'Should we continue?',
      profile,
    });

    // Divergence is surfaced instead of first-stance-wins: with no judge to
    // reconcile free-text stances, the panel abstains rather than silently
    // letting the first seat's stance win.
    expect(result).toMatchObject({
      status: 'abstained',
      resolution: 'none',
      judgeUsed: false,
    });
    expect(result.reason).toMatch(/multiple distinct stances/i);
    expect(result.votes.filter((vote) => vote.status === 'valid')).toHaveLength(2);
  });

  it('decides on a single stance when optionless and judge is disabled', async () => {
    const profile = {
      id: 'open-single-stance',
      name: 'Open Single Stance',
      description: '',
      seats: [{ id: 'executor', persona: 'executor' }],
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
      voterResponses: new Map([['executor', '{"stance":"continue, evidence is solid."}']]),
    });
    const result = await orchestrator.ask({
      question: 'Should we continue?',
      profile,
    });

    expect(result).toMatchObject({
      status: 'decided',
      resolution: 'first_stance',
      answer: 'continue, evidence is solid.',
      judgeUsed: false,
    });
    expect(result.votes.filter((vote) => vote.status === 'valid')).toHaveLength(1);
  });

  it('decides when multiple optionless stances are identical and no judge is configured', async () => {
    const profile = {
      id: 'open-identical-stances',
      name: 'Open Identical Stances',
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
        ['executor', '{"stance":"proceed carefully"}'],
        ['auditor', '{"stance":"proceed carefully"}'],
      ]),
    });
    const result = await orchestrator.ask({
      question: 'Should we proceed?',
      profile,
    });

    // Identical free-text stances are unanimous, not divergent — a decision,
    // not an abstain.
    expect(result).toMatchObject({
      status: 'decided',
      resolution: 'first_stance',
      answer: 'proceed carefully',
      judgeUsed: false,
    });
    expect(result.votes.filter((vote) => vote.status === 'valid')).toHaveLength(2);
  });
});
