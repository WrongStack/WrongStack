import type { CouncilLLMCaller, CouncilProfileConfig } from '@wrongstack/contracts/types/council';
import type { OneShotLLMInput, OneShotLLMResult } from '@wrongstack/contracts/types/one-shot-llm';
import { describe, expect, it, vi } from 'vitest';
import { CouncilOrchestrator } from '../../src/execution/council-orchestrator.js';
import { ok, QUESTION } from './council-orchestrator-fixture.js';

describe('CouncilOrchestrator — status + usage consistency', () => {
  const hangingCaller = (onCall: () => void): CouncilLLMCaller => ({
    async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
      onCall();
      // Hangs until the orchestrator's signal aborts, like a real provider
      // observing the abort signal.
      await new Promise<void>((_resolve, reject) => {
        if (input.signal?.aborted) return reject(new Error('aborted'));
        input.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
          once: true,
        });
      });
      return ok('{"optionId":"merge"}', input);
    },
  });

  it('marks votes failed, not cancelled, when the overall budget expires', async () => {
    // Consistency regression: the overall timeout aborts the combined signal,
    // so in-flight seats must be reported as failed (timeout), not cancelled —
    // only the CALLER's own signal means "cancelled".
    const orchestrator = new CouncilOrchestrator({
      caller: hangingCaller(() => {}),
      maxConcurrency: 1,
    });
    const profile = {
      id: 'overall-timeout-status',
      name: 'Overall Timeout',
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
      perCallTimeoutMs: 100,
      overallTimeoutMs: 100,
    } satisfies CouncilProfileConfig;
    const result = await orchestrator.ask({ ...QUESTION, profile });
    expect(result.status).toBe('failed');
    expect(result.reason).toMatch(/overall timeout/i);
    expect(result.votes).toHaveLength(4);
    // In-flight seats aborted by the budget are failures, and they share the
    // canonical timeout error with seats that never started.
    expect(result.votes.every((vote) => vote.status === 'failed')).toBe(true);
    expect(result.votes.every((vote) => vote.error?.includes('overall timeout'))).toBe(true);
  }, 3_000);

  it('does not report a judge verdict produced after the overall budget expired', async () => {
    const profile = {
      id: 'post-expiry-judge',
      name: 'Post Expiry Judge',
      description: '',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'auditor' },
      ],
      judge: { role: 'reviewer' },
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 100,
      overallTimeoutMs: 100,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    // Voters tie (merge vs hold) so the judge is required; the judge is
    // signal-blind and returns a verdict AFTER the overall budget expired.
    const seatCaller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        const seatMatch = /Seat id: ([a-z0-9-]+)/.exec(input.userPrompt ?? '');
        const seatId = seatMatch?.[1] ?? 'unknown';
        return ok(seatId === 'a' ? '{"optionId":"merge"}' : '{"optionId":"hold"}', input);
      },
    };
    const signalBlindJudge: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return ok('{"optionId":"merge"}', input);
      },
    };
    const orchestrator = new CouncilOrchestrator({
      caller: seatCaller,
      judgeCaller: signalBlindJudge,
      maxConcurrency: 2,
    });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    // A decision derived from a post-expiry judge call must be surfaced as a
    // timeout failure, not 'decided'.
    expect(result.status).toBe('failed');
    expect(result.reason).toBe('Council overall timeout exceeded.');
    expect(result.judgeUsed).toBe(true);
  }, 3_000);

  it('rejects late ballots from signal-blind callers after the overall timeout', async () => {
    // A caller may keep running after cancellation, but its late ballots
    // must never become valid votes or mutate the returned usage.
    const signalBlind: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        await new Promise((resolve) => setTimeout(resolve, 120));
        return ok('{"optionId":"merge"}', input);
      },
    };
    const profile = {
      id: 'standalone-timeout',
      name: 'Standalone Timeout',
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
      // Equal budgets exercise overall expiry before the per-call timers.
      perCallTimeoutMs: 100,
      overallTimeoutMs: 100,
    } satisfies import('@wrongstack/contracts/types/council').CouncilProfileConfig;
    const orchestrator = new CouncilOrchestrator({ caller: signalBlind, maxConcurrency: 2 });
    const result = await orchestrator.ask({ ...QUESTION, profile });

    expect(result.status).toBe('failed');
    expect(result.votes.every((vote) => vote.status === 'failed')).toBe(true);
    expect(
      result.errors?.every((error) => error.includes('Council overall timeout exceeded.')),
    ).toBe(true);
    const usage = { ...result.usage };
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(result.usage).toEqual(usage);
  }, 3_000);

  it('marks votes cancelled when the caller signal aborts mid-run', async () => {
    const controller = new AbortController();
    let started = 0;
    const orchestrator = new CouncilOrchestrator({
      caller: hangingCaller(() => {
        started += 1;
      }),
      maxConcurrency: 2,
    });
    const pending = orchestrator.ask({ ...QUESTION, signal: controller.signal });
    await vi.waitFor(() => expect(started).toBeGreaterThan(0));
    controller.abort();
    const result = await pending;
    expect(result.status).toBe('cancelled');
    expect(result.votes.length).toBeGreaterThan(0);
    expect(result.votes.every((vote) => vote.status === 'cancelled')).toBe(true);
  }, 3_000);

  it('attributes provider/model and real duration to a seat call that throws', async () => {
    const throwing: CouncilLLMCaller = {
      async call(): Promise<OneShotLLMResult> {
        await new Promise((resolve) => setTimeout(resolve, 15));
        throw new Error('boom');
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller: throwing, maxConcurrency: 1 });
    const profile = {
      id: 'throw-attribution',
      name: 'Throw Attribution',
      description: '',
      seats: [{ id: 'a', persona: 'executor', target: { providerId: 'p1', model: 'm1' } }],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies CouncilProfileConfig;
    const result = await orchestrator.ask({ ...QUESTION, profile });
    const vote = result.votes[0]!;
    expect(vote.status).toBe('failed');
    expect(vote.error).toContain('boom');
    expect(vote.provider).toBe('p1');
    expect(vote.model).toBe('m1');
    expect(vote.durationMs).toBeGreaterThanOrEqual(10);
    // One seat, two deliberation rounds.
    expect(result.usage.calls).toBe(2);
  });

  it('counts reported fallback attempts in usage.calls', async () => {
    const multiAttempt: CouncilLLMCaller = {
      async call(): Promise<OneShotLLMResult> {
        return {
          text: '{"optionId":"merge"}',
          model: 'm',
          provider: 'p',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: true,
          attempts: 3,
        };
      },
    };
    const profile = {
      id: 'attempts-count',
      name: 'Attempts',
      description: '',
      seats: [{ id: 'a', persona: 'executor' }],
      judge: false,
      quorumFraction: 0.5,
      approvalFraction: 0.5,
      distinctness: 'model' as const,
      voterMaxTokens: 300,
      judgeMaxTokens: 500,
      perCallTimeoutMs: 30_000,
      overallTimeoutMs: 90_000,
    } satisfies CouncilProfileConfig;
    const orchestrator = new CouncilOrchestrator({ caller: multiAttempt, maxConcurrency: 1 });
    const result = await orchestrator.ask({ ...QUESTION, profile });
    expect(result.status).toBe('decided');
    // 3 reported attempts per call, one seat, two deliberation rounds.
    expect(result.usage.calls).toBe(6);
  });
});

describe('CouncilOrchestrator — truncation attribution', () => {
  const truncated = (text: string): OneShotLLMResult => ({
    text,
    model: 'test-model',
    provider: 'test',
    tokens: { input: 10, output: 5, total: 15 },
    durationMs: 1,
    fromFallback: false,
    stopReason: 'max_tokens',
  });

  it('appends the voter budget to an invalid vote cut off at max_tokens', async () => {
    // A reasoning model that spends its whole output budget thinking returns
    // empty/mid-JSON text with stopReason max_tokens. The bare parse error
    // ("did not contain JSON") pointed operators away from the actual fix.
    const caller: CouncilLLMCaller = {
      async call(): Promise<OneShotLLMResult> {
        return truncated('{"optionId":');
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const profile = {
      id: 'trunc-voter',
      seats: [{ id: 'a', persona: 'executor' }],
      judge: false,
      voterMaxTokens: 123,
    } satisfies CouncilProfileConfig;
    const result = await orchestrator.ask({ ...QUESTION, profile });
    const vote = result.votes[0];
    expect(vote?.status).toBe('invalid');
    expect(vote?.error).toContain('truncated at maxTokens=123');
  });

  it('appends the judge budget when the judge response is cut off at max_tokens', async () => {
    const caller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        const isJudge = (input.userPrompt ?? '').includes('<council-ballots>');
        if (isJudge) return truncated('{"optionId');
        // Split panel forces the judge to run.
        const seatId = /Seat id: ([a-z0-9-]+)/.exec(input.userPrompt ?? '')?.[1];
        return ok(seatId === 'a' ? '{"optionId":"merge"}' : '{"optionId":"hold"}', input);
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const profile = {
      id: 'trunc-judge',
      seats: [
        { id: 'a', persona: 'executor' },
        { id: 'b', persona: 'skeptic' },
      ],
      judge: { role: 'reviewer' },
      judgeMaxTokens: 77,
    } satisfies CouncilProfileConfig;
    const result = await orchestrator.ask({ ...QUESTION, profile });
    expect(result.judgeUsed).toBe(true);
    expect(result.errors?.some((e) => e.includes('truncated at maxTokens=77'))).toBe(true);
  });
});

describe('CouncilOrchestrator — deliberation rounds', () => {
  /** A caller that answers per (seatId, round) so a seat can change its mind. */
  function roundCaller(script: Record<string, string[]>) {
    const prompts: OneShotLLMInput[] = [];
    const seen = new Map<string, number>();
    const caller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        const user = input.userPrompt ?? '';
        prompts.push(input);
        const seatId = /Seat id: ([a-z0-9-]+)/.exec(user)?.[1] ?? 'unknown';
        const round = seen.get(seatId) ?? 0;
        seen.set(seatId, round + 1);
        const answers = script[seatId] ?? ['{"optionId":"merge"}'];
        const text = answers[Math.min(round, answers.length - 1)] ?? answers[0]!;
        return {
          text,
          model: 'm',
          provider: 'p',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
        };
      },
    };
    return { caller, prompts };
  }

  const threeSeats = (over: Partial<CouncilProfileConfig> = {}): CouncilProfileConfig => ({
    id: 'delib',
    seats: [
      { id: 'a', persona: 'executor' },
      { id: 'b', persona: 'skeptic' },
      { id: 'c', persona: 'auditor' },
    ],
    judge: false,
    distinctness: 'none',
    ...over,
  });

  it('keeps round 1 independent and shows the other ballots from round 2', async () => {
    const { caller, prompts } = roundCaller({
      a: ['{"optionId":"merge","rationale":"ship it"}'],
      b: ['{"optionId":"merge","rationale":"fine"}'],
      c: ['{"optionId":"merge","rationale":"ok"}'],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({ ...QUESTION, profile: threeSeats() });

    expect(result.rounds).toBe(2);
    const round1 = prompts.slice(0, 3).map((p) => p.userPrompt ?? '');
    const round2 = prompts.slice(3).map((p) => p.userPrompt ?? '');
    // The panel's value is independence; round 1 must never leak a peer view.
    expect(round1.some((p) => p.includes('council-deliberation'))).toBe(false);
    expect(round2.every((p) => p.includes('<council-deliberation>'))).toBe(true);
    expect(round2[0]).toContain('"seatId":"b"');
    // A seat sees its OWN previous ballot marked, so it can hold a position
    // rather than re-deriving one from scratch.
    expect(round2[0]).toContain('"isYou":true');
  });

  it('tallies the final round and records the seats that moved', async () => {
    const { caller } = roundCaller({
      // The skeptic is persuaded in round 2; the panel flips to unanimous.
      a: ['{"optionId":"merge"}', '{"optionId":"merge"}'],
      b: ['{"optionId":"hold"}', '{"optionId":"merge"}'],
      c: ['{"optionId":"merge"}', '{"optionId":"merge"}'],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({ ...QUESTION, profile: threeSeats() });

    expect(result.optionId).toBe('merge');
    expect(result.roundVotes[0]?.find((v) => v.seatId === 'b')?.optionId).toBe('hold');
    expect(result.votes.find((v) => v.seatId === 'b')?.optionId).toBe('merge');
    expect(result.votes.find((v) => v.seatId === 'b')?.changed).toBe(true);
    expect(result.deliberationChanges).toBe(1);
  });

  it('reports nothing changed when the panel holds its positions', async () => {
    const { caller } = roundCaller({
      a: ['{"optionId":"merge"}'],
      b: ['{"optionId":"merge"}'],
      c: ['{"optionId":"merge"}'],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({ ...QUESTION, profile: threeSeats() });

    // 0 is the honest signal that the extra round bought cost and nothing else.
    expect(result.deliberationChanges).toBe(0);
    expect(result.warnings ?? []).toEqual([]);
  });

  it('warns when a majority of the panel converges in one round', async () => {
    const { caller } = roundCaller({
      a: ['{"optionId":"hold"}', '{"optionId":"merge"}'],
      b: ['{"optionId":"hold"}', '{"optionId":"merge"}'],
      c: ['{"optionId":"merge"}', '{"optionId":"merge"}'],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({ ...QUESTION, profile: threeSeats() });

    // A clean unanimous verdict that was manufactured by conformity looks
    // BETTER than the split it came from — the warning is the only signal.
    expect(result.warnings?.some((w) => w.includes('convergence'))).toBe(true);
  });

  it('warns when a veto seat folds after seeing the other ballots', async () => {
    const { caller } = roundCaller({
      a: ['{"optionId":"merge"}'],
      b: ['{"optionId":"hold"}', '{"optionId":"merge"}'],
      c: ['{"optionId":"merge"}'],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile: threeSeats({
        seats: [
          { id: 'a', persona: 'executor' },
          { id: 'b', persona: 'skeptic', veto: true },
          { id: 'c', persona: 'auditor' },
        ],
      }),
    });

    // The veto seat is the panel's safety property; a folded veto removes it.
    expect(result.warnings?.some((w) => w.includes('veto seat "b"'))).toBe(true);
  });

  it('runs exactly one round when deliberation is disabled', async () => {
    const { caller, prompts } = roundCaller({ a: ['{"optionId":"merge"}'] });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile: threeSeats({ seats: [{ id: 'a', persona: 'executor' }], deliberationRounds: 1 }),
    });

    expect(result.rounds).toBe(1);
    expect(prompts).toHaveLength(1);
    expect(result.roundVotes).toHaveLength(1);
    expect(result.deliberationChanges).toBe(0);
  });

  it('falls back to the last usable round when a later round fails wholesale', async () => {
    let round = 0;
    const caller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        round += 1;
        const base = {
          model: 'm',
          provider: 'p',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
        };
        // Round 1 votes cleanly; round 2's transport dies.
        if ((input.userPrompt ?? '').includes('<council-deliberation>')) {
          return { ...base, text: '', error: 'upstream 503' };
        }
        void round;
        return { ...base, text: '{"optionId":"merge"}' };
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile: threeSeats({ seats: [{ id: 'a', persona: 'executor' }] }),
    });

    // A dead second round must not throw away a perfectly good first one.
    expect(result.status).toBe('decided');
    expect(result.optionId).toBe('merge');
    expect(result.roundVotes).toHaveLength(2);
  });

  it('short-circuits deliberation rounds early when a veto seat casts a refusal', async () => {
    let callCount = 0;
    const caller: CouncilLLMCaller = {
      async call(): Promise<OneShotLLMResult> {
        callCount += 1;
        return {
          model: 'm',
          provider: 'p',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
          text: '{"optionId":"council_refuse"}',
        };
      },
    };
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const result = await orchestrator.ask({
      ...QUESTION,
      profile: threeSeats({
        seats: [{ id: 'skeptic', persona: 'skeptic', veto: true }],
        deliberationRounds: 3,
      }),
    });

    // Even though 3 rounds were configured, it should stop at round 1 because veto cannot be overturned.
    expect(result.status).toBe('denied');
    expect(result.resolution).toBe('veto');
    expect(result.rounds).toBe(1);
    expect(result.roundVotes).toHaveLength(1);
    expect(callCount).toBe(1);
  });

  it('preserves deliberationChanges and veto-fold warnings across 3+ rounds and when the final round falls back (F935)', async () => {
    const { caller } = roundCaller({
      a: [
        '{"optionId":"hold","rationale":"round 1 veto stance"}',
        '{"optionId":"merge","rationale":"round 2 fold"}',
        '{"optionId":"merge","rationale":"round 3 steady"}',
      ],
      b: [
        '{"optionId":"merge","rationale":"ship"}',
        '{"optionId":"merge","rationale":"ship"}',
        '{"optionId":"merge","rationale":"ship"}',
      ],
    });
    const orchestrator = new CouncilOrchestrator({ caller, maxConcurrency: 1 });
    const threeRoundRes = await orchestrator.ask({
      ...QUESTION,
      profile: threeSeats({
        seats: [
          { id: 'a', persona: 'skeptic', veto: true },
          { id: 'b', persona: 'executor' },
        ],
        deliberationRounds: 3,
      }),
    });
    expect(threeRoundRes.deliberationChanges).toBe(1);
    expect(threeRoundRes.warnings?.some((w) => w.includes('veto seat "a" changed its vote'))).toBe(
      true,
    );

    const seen = new Map<string, number>();
    const fallbackCaller: CouncilLLMCaller = {
      async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
        const seatId = /Seat id: ([a-z0-9-]+)/.exec(input.userPrompt ?? '')?.[1] ?? 'unknown';
        const r = (seen.get(seatId) ?? 0) + 1;
        seen.set(seatId, r);
        if (r === 3) throw new Error('round 3 outage');
        const optionId = seatId === 'a' && r === 1 ? 'hold' : 'merge';
        return {
          text: JSON.stringify({ optionId, rationale: 'ok' }),
          model: 'm',
          provider: 'p',
          tokens: { input: 1, output: 1, total: 2 },
          durationMs: 1,
          fromFallback: false,
        };
      },
    };
    const fallbackOrch = new CouncilOrchestrator({ caller: fallbackCaller, maxConcurrency: 1 });
    const fallbackRes = await fallbackOrch.ask({
      ...QUESTION,
      profile: threeSeats({
        seats: [
          { id: 'a', persona: 'skeptic', veto: true },
          { id: 'b', persona: 'executor' },
        ],
        deliberationRounds: 3,
      }),
    });
    expect(fallbackRes.warnings?.some((w) => w.includes('veto seat "a" changed its vote'))).toBe(
      true,
    );
  });
});
