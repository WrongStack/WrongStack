/**
 * Caller-scoped System One judging for the project daemon (protocol v11).
 *
 * Verification runs here, inside the daemon, but the criterion judge is a host
 * capability: it is built from the host's TypeSafe account and configuration
 * (`runtime/src/container.ts`), in the host's process. The daemon stays
 * LLM-free and never judges anything itself. Instead, while a `domainCall`
 * from a host that advertised `criterionJudge` is running, the daemon's
 * installed judge forwards each criterion to THAT host over the same socket
 * and waits for its answer.
 *
 * Every failure mode resolves to "no judgment" — the plugin's existing
 * undecided/`skipped` outcome — never to a verdict: no caller scope, a caller
 * that did not advertise, a closed socket, a timeout, or an answer from a
 * different connection.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import {
  type KanbanCriterionJudge,
  type KanbanCriterionJudgeInput,
  type KanbanCriterionJudgeResult,
  setKanbanCriterionJudge,
} from '../verification/plugins/system-one.js';
import type { ClientState } from './project-server-frames.js';
import { sendFrame } from './project-server-frames.js';
import type { KanbanCriterionJudgeFrame } from './protocol.js';

/**
 * Well under the client's 30s request timeout: a judge that does not answer
 * must leave the criterion open, not time out the whole verification call.
 */
export const CRITERION_JUDGE_TIMEOUT_MS = 15_000;

interface CallerScope {
  state: ClientState;
}

interface PendingJudgment {
  state: ClientState;
  timer: ReturnType<typeof setTimeout>;
  settle: (result: KanbanCriterionJudgeResult | undefined) => void;
}

const callerScope = new AsyncLocalStorage<CallerScope>();
const pending = new Map<string, PendingJudgment>();

/** Run `fn` with the calling client as the judge, when it advertised one. */
export function runWithCallerCriterionJudge<T>(
  state: ClientState,
  advertised: boolean,
  fn: () => Promise<T>,
): Promise<T> {
  return advertised ? callerScope.run({ state }, fn) : fn();
}

function relayToCaller(scope: CallerScope): KanbanCriterionJudge {
  return (input: KanbanCriterionJudgeInput) =>
    new Promise<KanbanCriterionJudgeResult | undefined>((resolve) => {
      const { state } = scope;
      if (state.socket.destroyed) {
        resolve(undefined);
        return;
      }
      const judgeId = randomUUID();
      const timer = setTimeout(
        () => settleCriterionJudgment(judgeId, state, undefined),
        CRITERION_JUDGE_TIMEOUT_MS,
      );
      timer.unref?.();
      pending.set(judgeId, {
        state,
        timer,
        settle: resolve,
      });
      const frame: KanbanCriterionJudgeFrame = {
        type: 'criterion-judge',
        judgeId,
        input: {
          criterion: input.criterion,
          diff: input.diff,
          changedFiles: [...input.changedFiles],
        },
      };
      try {
        sendFrame(state.socket, frame);
      } catch {
        settleCriterionJudgment(judgeId, state, undefined);
      }
    });
}

/**
 * Deliver a host's answer. Only the connection the request was sent on may
 * settle it; anything else (unknown id, another socket) is refused.
 */
export function settleCriterionJudgment(
  judgeId: string,
  state: ClientState,
  result: KanbanCriterionJudgeResult | undefined,
): boolean {
  const entry = pending.get(judgeId);
  if (!entry || entry.state !== state) return false;
  pending.delete(judgeId);
  clearTimeout(entry.timer);
  entry.settle(result);
  return true;
}

/** A closed connection cannot answer: its open judgments resolve to none. */
export function dropClientCriterionJudgments(state: ClientState): void {
  for (const [judgeId, entry] of pending) {
    if (entry.state === state) settleCriterionJudgment(judgeId, state, undefined);
  }
}

/**
 * Install the daemon's judge: available only inside an advertising caller's
 * scope, and always answered by that caller.
 */
export function installDaemonCriterionJudge(): void {
  setKanbanCriterionJudge(
    () => {
      const scope = callerScope.getStore();
      return scope ? relayToCaller(scope) : undefined;
    },
    { isAvailable: () => callerScope.getStore() !== undefined },
  );
}
