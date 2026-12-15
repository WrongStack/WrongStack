import type { Budget, LibraryRef } from '../types.js';

/** `waiting` = parked on a human decision (an approval node, here or in a child run). */
export type RunStatus = 'running' | 'waiting' | 'success' | 'failure' | 'cancelled' | 'interrupted';

export interface ApprovalRequest {
  node: string;
  attempt: number;
  message: string;
  options: string[];
  /** ISO time after which the approval decides itself (onTimeout), if set. */
  expiresAt?: string | undefined;
  onTimeout?: string | undefined;
}

export interface RunMeta {
  runId: string;
  pipelineId: string;
  /** Library reference, or null for a pipeline run from a file outside the library. */
  pipelineRef: LibraryRef | null;
  /** Content hash of the pipeline text this run executes. */
  revision: string;
  /** The exact pipeline text, so resume never picks up a later edit. */
  pipelineText: string;
  /** Effective launch limits survive a pause, approval or retry. */
  budget?: Budget | undefined;
  /** Tier the pipeline came from; profile/prompt refs resolve from here. */
  tier: LibraryRef['tier'];
  projectRoot: string;
  inputs: Record<string, unknown>;
  trigger: {
    kind: string;
    detail?: string | undefined;
    /** The armed trigger (`tier:id#index`) that started the run. */
    key?: string | undefined;
  };
  status: RunStatus;
  createdAt: string;
  updatedAt: string;
  error?: { kind: string; message: string } | undefined;
  totals?: { costUsd: number; nodeRuns: number } | undefined;
  /** Set on a run started by a `pipeline`/`map` node. */
  parent?: { runId: string; node: string; attempt: number; index: number } | undefined;
  /** The pipeline `output:` rendered at success. */
  output?: Record<string, unknown> | undefined;
  /** What the run works on, when a trigger supplied it (a claimed Kanban task). */
  subject?: { kind: 'kanban'; boardId: string; taskId: string } | undefined;
}

export interface NodeUsage {
  costUsd?: number | undefined;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  iterations?: number | undefined;
  elapsedMs?: number | undefined;
}

export interface NodeResult {
  ok: boolean;
  output: unknown;
  error?: { kind: string; message: string } | undefined;
  usage?: NodeUsage | undefined;
  sessionId?: string | undefined;
  attempt: number;
  startedAt: string;
  finishedAt: string;
}

interface Base {
  seq: number;
  at: string;
}

export type LoomEvent =
  | (Base & { type: 'run.started'; inputs: Record<string, unknown> })
  | (Base & { type: 'run.resumed'; owner: string })
  | (Base & {
      type: 'node.started';
      node: string;
      attempt: number;
      resumedFrom?: string | undefined;
    })
  | (Base & {
      type: 'node.spawned';
      node: string;
      attempt: number;
      pid: number;
      outputFile: string;
    })
  | (Base & { type: 'node.session'; node: string; attempt: number; sessionId: string })
  | (Base & { type: 'node.finished'; node: string; result: NodeResult })
  | (Base & { type: 'vars.set'; node: string; vars: Record<string, unknown> })
  | (Base & {
      type: 'node.child';
      node: string;
      attempt: number;
      index: number;
      childRunId: string;
    })
  | (Base & { type: 'approval.requested'; request: ApprovalRequest })
  | (Base & {
      type: 'approval.resolved';
      node: string;
      attempt: number;
      choice: string;
      by: string;
    })
  | (Base & {
      type: 'edge.taken';
      from: string;
      to: string;
      edge: number | null;
      reason: 'guard' | 'default-end' | 'loop-exhausted' | 'loop-stalled';
      traversals?: number | undefined;
      fingerprint?: string | undefined;
    })
  | (Base & {
      type: 'run.finished';
      status: Exclude<RunStatus, 'running' | 'waiting'>;
      error?: { kind: string; message: string } | undefined;
      output?: Record<string, unknown> | undefined;
    })
  /** A finished (failed or cancelled) run reopened at `node` by a person. */
  | (Base & { type: 'run.retried'; node: string; by: string })
  /** A finished (failed or cancelled) run reopened past `node`, which a person gave a result. */
  | (Base & { type: 'run.skipped'; node: string; result: NodeResult; by: string });

/** Distributive omit so each event variant keeps its own fields. */
export type LoomEventInput = LoomEvent extends infer E
  ? E extends LoomEvent
    ? Omit<E, 'seq' | 'at'>
    : never
  : never;
