import type { CouncilLLMCaller, CouncilQuestion } from '@wrongstack/contracts/types/council';
import type { OneShotLLMInput, OneShotLLMResult } from '@wrongstack/contracts/types/one-shot-llm';
import { CouncilOrchestrator } from '../../src/execution/council-orchestrator.js';
import type { DEFAULT_COUNCIL_PROFILE_REGISTRY } from '../../src/execution/council-profiles.js';

interface CallPlan {
  voterResponses: Map<string, string>;
  voterErrors?: Map<string, string>;
  judgeResponse?: string;
  judgeError?: string;
  delay?: number | undefined;
}

interface CallLog {
  voterCalls: OneShotLLMInput[];
  judgeCalls: OneShotLLMInput[];
}

export function makeCaller(plan: CallPlan): { caller: CouncilLLMCaller; log: CallLog } {
  const log: CallLog = { voterCalls: [], judgeCalls: [] };
  const caller: CouncilLLMCaller = {
    async call(input: OneShotLLMInput): Promise<OneShotLLMResult> {
      const user = input.userPrompt ?? '';
      const isJudge = user.includes('<council-ballots>');
      if (isJudge) {
        log.judgeCalls.push(input);
        if (plan.judgeError) throw new Error(plan.judgeError);
        return ok(plan.judgeResponse ?? '{"optionId":"merge"}', input);
      }
      const seatMatch = /Seat id: ([a-z0-9-]+)/.exec(user);
      const seatId = seatMatch?.[1] ?? 'unknown';
      log.voterCalls.push(input);
      const error = plan.voterErrors?.get(seatId);
      if (error) return ok('', input, error);
      const text = plan.voterResponses.get(seatId) ?? '{"optionId":"merge"}';
      return ok(text, input);
    },
  };
  return { caller, log };
}

export function ok(text: string, input: OneShotLLMInput, error?: string): OneShotLLMResult {
  return {
    text,
    model: input.model ?? 'test-model',
    provider: input.providerId ?? 'test',
    tokens: { input: 10, output: 5, total: 15 },
    durationMs: 1,
    fromFallback: false,
    ...(error ? { error } : {}),
  };
}

export function makeOrchestrator(
  plan: CallPlan,
  opts: {
    profiles?: ReturnType<typeof DEFAULT_COUNCIL_PROFILE_REGISTRY.require>;
    refusalOptionId?: string | undefined;
  } = {},
): { orchestrator: CouncilOrchestrator; log: CallLog } {
  const { caller, log } = makeCaller(plan);
  const orchestrator = new CouncilOrchestrator({
    caller,
    refusalOptionId: opts.refusalOptionId,
    maxConcurrency: 2,
  });
  return { orchestrator, log };
}

export const QUESTION: CouncilQuestion = {
  question: 'Should we merge the risky change?',
  options: [
    { id: 'merge', label: 'Merge it' },
    { id: 'hold', label: 'Hold for review' },
  ],
};
