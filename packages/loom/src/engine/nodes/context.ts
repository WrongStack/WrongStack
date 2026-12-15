import type { ApprovalRequest, RunMeta, RunStatus } from '../../journal/events.js';
import type { LoomLibrary } from '../../library/library.js';
import type { LoomPorts } from '../../ports.js';
import type { NodeDef, PipelineDef } from '../../types.js';

export interface NodeOutcome {
  ok: boolean;
  output: unknown;
  error?: { kind: string; message: string } | undefined;
  usage?: import('../../journal/events.js').NodeUsage | undefined;
  sessionId?: string | undefined;
  /** For set nodes: variables to merge into `vars`. */
  setVars?: Record<string, unknown> | undefined;
}

export interface ChildOutcome {
  costUsd?: number;
  runId: string;
  status: RunStatus;
  output: Record<string, unknown> | null;
  vars: Record<string, unknown>;
  error?: { kind: string; message: string } | undefined;
}

export interface ChildRuns {
  /**
   * The child run for item `index` of this attempt: the journalled one if it
   * exists (created now if the engine died before creating it), else a new id
   * journalled BEFORE the run is created, so a resume never starts a second child.
   */
  ensure(
    index: number,
    ref: string,
    inputs: Record<string, unknown>,
    itemCount?: number,
  ): Promise<string>;
  /** Drive a child run until it stops; an interrupted parent interrupts it too. */
  drive(childRunId: string): Promise<ChildOutcome>;
}

export interface NodeContext {
  meta: RunMeta;
  pipeline: PipelineDef;
  id: string;
  node: NodeDef;
  attempt: number;
  scope: Record<string, unknown>;
  library: LoomLibrary;
  ports: LoomPorts;
  signal: AbortSignal;
  file(suffix: string): string;
  /** Remaining run budget in USD, when the pipeline sets one. */
  remainingBudgetUsd: number | undefined;
  /** Set when this attempt replaces one interrupted by an engine crash. */
  resume?: { sessionId?: string | undefined } | undefined;
  /** Park the run on a human decision. Never returns: the run stops as `waiting`. */
  requestApproval(request: Omit<ApprovalRequest, 'node' | 'attempt'>): Promise<never>;
  /** Child runs of this node attempt (pipeline/map nodes). */
  children: ChildRuns;
  spawned(pid: number, outputFile: string): Promise<void>;
  session(sessionId: string): Promise<void>;
  progress?: ((event: Record<string, unknown>) => void) | undefined;
}
