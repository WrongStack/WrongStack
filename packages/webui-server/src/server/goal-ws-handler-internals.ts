import type { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import type { AgentFactory } from '@wrongstack/coordination';
import type { Agent, Context } from '@wrongstack/core/agent';
import type {
  GoalRunPersistence,
  PhaseGraph,
  PhaseNode,
  PhaseOrchestrator,
  PhaseStore,
  PhaseTemplate,
} from '@wrongstack/goal';
import type { WorktreeManager } from '@wrongstack/worktree';
import type { WebSocket } from 'ws';
import type { GoalWsRunControlsHost } from './goal-ws-run-controls.js';

export interface WSClient {
  ws: WebSocket;
  id: string;
  cleanup: () => void;
}

// A board association is in-process metadata, never a field from a JSON frame.
export const sourceBoard = Symbol('goal.sourceBoard');
export interface GoalWSMessage {
  [sourceBoard]?: string | undefined;
  type: string;
  payload?: Record<string, unknown>;
}

/**
 * The live `GoalWebSocketHandler` instance as seen by its extracted helper
 * modules (message dispatch, multi-Goal routing, host builders). The handler
 * hands out `this` cast to this shape after a compile-time `satisfies` check,
 * so helpers read and write the owner's real fields and call its real methods.
 */
export interface GoalWsHandlerInternals extends GoalWsRunControlsHost {
  readonly goals: Map<string, GoalWsHandlerInternals>;
  readonly selections: WeakMap<WebSocket, string>;
  readonly clients: Set<WSClient>;
  catalogInFlight: boolean;
  catalogTimer: ReturnType<typeof setInterval> | null;
  disposed: boolean;
  broadcastInterval: ReturnType<typeof setInterval> | null;
  lastGraphFingerprint: string;
  lastProgressJson: string;
  readOnly: boolean;
  stopGeneration: number;
  assessSeq: number;
  readonly agent: Agent;
  readonly context: Context;
  readonly logger: Logger;
  readonly events: EventBus | undefined;
  readonly taskAgentFactory: AgentFactory | undefined;
  readonly onBoardState: ((graphId: string, state: Record<string, unknown>) => void) | undefined;
  store: PhaseStore;
  persistence: GoalRunPersistence;
  readonly priceUsage:
    | ((
        usage: import('@wrongstack/contracts/types').Usage,
        source: { providerId: string; model: string },
      ) => Promise<number | null>)
    | undefined;
  worktrees: WorktreeManager | null;
  addClient(ws: WebSocket): void;
  dispose(): void;
  handleMessage(ws: WebSocket, msg: GoalWSMessage): Promise<void>;
  handleAssess(ws: WebSocket, payload?: Record<string, unknown>): Promise<void>;
  handleStart(payload?: Record<string, unknown>): Promise<void>;
  handleResumeGraph(graphId: string, budget?: unknown): Promise<void>;
  handleClear(): Promise<void>;
  handleRevert(): Promise<void>;
  planPhases(goal: string, signal?: AbortSignal): Promise<PhaseTemplate[]>;
  executeTaskWithAgent(
    task: import('@wrongstack/contracts/types').TaskNode,
    phaseId: string,
    env?: { cwd?: string | undefined; branch?: string | undefined },
    signal?: AbortSignal | undefined,
    onUsage?:
      | ((
          usage: import('@wrongstack/contracts/types').Usage,
          source: { providerId: string; model: string },
        ) => void)
      | undefined,
  ): Promise<unknown>;
  runRepairPhase(
    phase: Pick<PhaseNode, 'name'>,
    failure: string,
    attempt: number,
    env?: { cwd?: string | undefined; branch?: string | undefined },
    finalPrompt?: string | undefined,
    onUsage?:
      | ((
          usage: import('@wrongstack/contracts/types').Usage,
          source: { providerId: string; model: string },
        ) => void)
      | undefined,
  ): Promise<string>;
  runChimeraReview(
    task: import('@wrongstack/contracts/types').TaskNode,
    phaseId: string,
    result: unknown,
    cwd?: string | undefined,
  ): Promise<void>;
  persistDetached(graph: PhaseGraph): void;
  afterBoardMutation(): void | Promise<void>;
  startBroadcast(): void;
  sendState(client: WSClient): void;
  broadcastCatalog(options?: { onlyIfChanged?: boolean }): Promise<void>;
  orchestrator: PhaseOrchestrator | null;
}
