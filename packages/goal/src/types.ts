/**
 * Goal - types for autonomous phase-based workflows.
 *
 * A project is split into phases; each phase contains tasks.
 * Phases are dependency-aware: the next phase cannot start until all tasks
 * in the current phase complete. Parallel phases are optionally supported.
 */

import type { BrainArbiter } from '@wrongstack/contracts/types/brain';
import type { TaskGraph, TaskNode } from '@wrongstack/contracts/types/task-graph';

// ─── Phase Status ───────────────────────────────────────────────────────────

export type PhaseStatus =
  | 'pending' // Not started yet; waiting for a previous phase
  | 'ready' // Ready to start because previous phases completed
  | 'running' // Actively running
  | 'paused' // Paused by the user
  | 'completed' // All tasks finished
  | 'failed' // At least one task failed and retries are exhausted
  | 'skipped'; // Skipped

// ─── Phase Node ─────────────────────────────────────────────────────────────

export interface PhaseNode {
  id: string;
  /** Phase name, e.g. "Discovery", "Design", "Implementation", "Testing". */
  name: string;
  description: string;
  status: PhaseStatus;
  /** Task graph for this phase. */
  taskGraph: TaskGraph;
  /** Previous phase IDs; this phase cannot start until they complete. */
  dependsOn: string[];
  /** Next phase IDs. */
  nextPhases: string[];
  /** Whether this phase can run in parallel before the previous phase finishes. */
  parallelizable: boolean;
  /** Phase priority. */
  priority: 'critical' | 'high' | 'medium' | 'low';
  /** Estimated duration in hours. */
  estimateHours: number;
  /** Actual duration in milliseconds. */
  actualDurationMs?: number | undefined;
  /** Start time. */
  startedAt?: number | undefined;
  /** Completion time. */
  completedAt?: number | undefined;
  /** Agents assigned to this phase. */
  assignedAgents: string[];
  /** Phase metadata. */
  metadata?: Record<string, unknown> | undefined;
  createdAt: number;
  updatedAt: number;
}

// ─── Phase Graph ────────────────────────────────────────────────────────────

export interface PhaseGraph {
  revision?: number | undefined;
  integrationCommits?: string[] | undefined;
  sourceBoardId?: string | undefined;

  id: string;
  /** Durable control state; phase/task status alone cannot represent a paused run. */
  runState?: 'planning' | 'running' | 'paused' | 'stopped' | 'completed' | 'failed' | undefined;
  leaseScope?: 'goal' | 'project' | undefined;
  runError?: string | undefined;
  /** Dedicated goal checkout. Phase merges stay here until the operator integrates it. */
  workspace?: { dir: string; branch: string; baseBranch: string } | undefined;
  /** Session that started this Goal run, retained when its graph is resumed. */
  sessionId?: string | undefined;
  /** Project title. */
  title: string;
  description: string;
  phases: Map<string, PhaseNode>;
  /** Starting phase IDs. */
  rootPhaseIds: string[];
  /** Active phase IDs with running status. */
  activePhaseIds: string[];
  /** Completed phase IDs. */
  completedPhaseIds: string[];
  /** Failed phase IDs. */
  failedPhaseIds: string[];
  /** Whether autonomous mode is active. */
  autonomous: boolean;
  /** Stop when all phases complete. */
  stopOnComplete: boolean;
  /** Split into separate kanban boards per phase. */
  multiBoard?: boolean | undefined;
  /** Run typecheck/lint verification after each task. */
  verifyTasks?: boolean | undefined;
  /** Enable chimera auto-review for this run. */
  chimeraReview?: boolean | undefined;
  /** Whether this run used phase worktrees; persisted for safe resume. */
  worktrees?: boolean | undefined;
  /** Base tip before the run's first merge, retained across process restart. */
  runBase?: { branch: string; sha: string } | undefined;
  /** Operator limits checked before each task starts (see `goal-budget.ts`). */
  budget?: import('./goal-budget.js').GoalBudget | undefined;
  /** Tasks started and active run time counted against `budget`, across resumes. */
  budgetUsage?: import('./goal-budget.js').GoalBudgetUsage | undefined;
  /** Verification of the fully merged base tree after every phase integrates. */
  finalVerification?:
    | {
        status: 'passed' | 'failed';
        checkedAt: number;
        cwd?: string | undefined;
        revision?: number | undefined;
        error?: string | undefined;
        /** Something that should have been checked gave no verdict; see `note`. */
        skipped?: boolean | undefined;
        /** What the project's own tests said; absent when a custom command decided. */
        tests?: 'passed' | 'failed' | 'not_run' | undefined;
        /** What the verdict does not cover, for a person to read. */
        note?: string | undefined;
      }
    | undefined;
  /** Where the finished work went once a person merged it. */
  delivery?:
    | {
        kind: 'merged';
        at: number;
        base: string;
        /** Absent when the base already held the same content. */
        sha?: string | undefined;
        /** The person merged a result that no check covered. */
        unchecked?: boolean | undefined;
      }
    | {
        /** Published for review elsewhere; the Goal can go on and be published again. */
        kind: 'pr';
        at: number;
        base: string;
        /** The commit of the Goal branch that was pushed last. */
        sha: string;
        url: string;
      }
    | undefined;
  createdAt: number;
  updatedAt: number;
  startedAt?: number | undefined;
  completedAt?: number | undefined;
}

// ─── Phase Progress ─────────────────────────────────────────────────────────

export interface PhaseProgress {
  totalPhases: number;
  pending: number;
  ready: number;
  running: number;
  paused: number;
  completed: number;
  failed: number;
  skipped: number;
  percentComplete: number;
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  estimatedHours: number;
  actualHours: number;
}

// ─── Phase Event Map ────────────────────────────────────────────────────────

interface PhaseEventPayloads {
  'phase.statusChange': { phaseId: string; from: PhaseStatus; to: PhaseStatus };
  'phase.started': {
    phaseId: string;
    name: string;
    totalTasks: number;
    completedTasks: number;
  };
  'phase.completed': { phaseId: string; name: string; durationMs: number };
  'phase.failed': { phaseId: string; name: string; error?: string | undefined };
  /** A task began executing — carries the worker agent so boards can show who is on it. */
  'phase.taskStarted': {
    phaseId: string;
    taskId: string;
    taskTitle: string;
    agentId?: string | undefined;
    agentName?: string | undefined;
  };
  'phase.taskCompleted': { phaseId: string; taskId: string; taskTitle: string };
  'phase.taskFailed': { phaseId: string; taskId: string; taskTitle: string; error: string };
  'phase.taskRetrying': {
    phaseId: string;
    taskId: string;
    taskTitle: string;
    attempt: number;
    maxRetries: number;
  };
  /** A task timed out — exceeded `taskTimeoutMs`. */
  'phase.taskTimedOut': {
    phaseId: string;
    taskId: string;
    taskTitle: string;
    timeoutMs: number;
  };
  'phase.allTasksDone': { phaseId: string; completed: number; failed: number };
  'phase.verifying': { phaseId: string; name: string; attempt: number };
  'phase.verifyFailed': {
    phaseId: string;
    name: string;
    attempt: number;
    error?: string | undefined;
  };
  'phase.repairing': { phaseId: string; name: string; attempt: number };
  'phase.conflictResolving': { phaseId: string; name: string; files: string[] };
  'phase.conflictResolved': { phaseId: string; name: string };
  'graph.completed': { graphId: string; durationMs: number };
  'graph.failed': { graphId: string; failedPhaseId: string; error: string };
  'graph.verifying': { graphId: string };
  'graph.verifyFailed': { graphId: string; error: string };
  'autonomous.tick': { activePhases: string[]; queuedPhases: string[] };
  'agent.assigned': { phaseId: string; agentId: string };
  'agent.released': { phaseId: string; agentId: string };
  /** A task was moved between phases from an interactive board. */
  'phase.taskMoved': { taskId: string; fromPhaseId: string; toPhaseId: string };
  /** A task was (re)assigned to a specific agent from an interactive board. */
  'phase.taskAssigned': {
    phaseId: string;
    taskId: string;
    agentId?: string | undefined;
    agentName?: string | undefined;
  };
  /** A task was added to a phase from an interactive board. */
  'phase.taskAdded': { phaseId: string; taskId: string; taskTitle: string };
}

export type PhaseEventMap = {
  [K in keyof PhaseEventPayloads]: PhaseEventPayloads[K] & {
    goalId?: string | undefined;
    sessionId?: string | undefined;
  };
};

export type PhaseEventName = keyof PhaseEventMap;

/**
 * All phase event names as a const array. Consumers (TUI, WebUI) should
 * import this rather than hardcoding string literals, so the compiler
 * catches drift when events are added or renamed.
 */
export const PHASE_EVENT_NAMES: readonly PhaseEventName[] = [
  'phase.statusChange',
  'phase.started',
  'phase.completed',
  'phase.failed',
  'phase.taskStarted',
  'phase.taskCompleted',
  'phase.taskFailed',
  'phase.taskRetrying',
  'phase.taskTimedOut',
  'phase.allTasksDone',
  'phase.verifying',
  'phase.verifyFailed',
  'phase.repairing',
  'phase.conflictResolving',
  'phase.conflictResolved',
  'phase.taskMoved',
  'phase.taskAssigned',
  'phase.taskAdded',
  'graph.completed',
  'graph.failed',
  'graph.verifying',
  'graph.verifyFailed',
  'autonomous.tick',
  'agent.assigned',
  'agent.released',
];

// ─── Phase Execution Context ────────────────────────────────────────────────

export interface PhaseExecutionContext {
  /**
   * Execute a task through an AI agent. `env` points to the phase git
   * worktree when available, so the agent runs in an isolated working directory.
   */
  executeTask: (
    task: TaskNode,
    phaseId: string,
    env?: { cwd?: string | undefined; branch?: string | undefined },
    signal?: AbortSignal | undefined,
  ) => Promise<unknown>;
  /**
   * Optional verification gate. Called after all tasks in a phase finish,
   * but before the phase is marked "completed" and its worktree is merged
   * back to the base branch. `env` points to the phase worktree when available;
   * verification should run in that isolated directory, such as typecheck/test.
   * If `ok:false` is returned, merge is blocked and `repairPhase` is attempted when available.
   *
   * If undefined, the gate is skipped for backward compatibility.
   */
  verifyPhase?:
    | ((
        phase: PhaseNode,
        env?: { cwd?: string | undefined; branch?: string | undefined },
      ) => Promise<{
        ok: boolean;
        output?: string | undefined;
        /** The checker found nothing to run (e.g. no scripts or no installed dependencies). */
        skipped?: boolean | undefined;
        /** What the verdict does not cover; kept with the phase's record. */
        note?: string | undefined;
      }>)
    | undefined;
  /**
   * Optional repair pass. When `verifyPhase` fails, it is called with the
   * captured error output. It should try to fix the code in the worktree
   * for example, through a repair subagent. Its return value is ignored;
   * the orchestrator reruns `verifyPhase` afterward. It is never called when `verifyPhase` is undefined.
   */
  repairPhase?:
    | ((
        phase: PhaseNode,
        failure: string,
        attempt: number,
        env?: { cwd?: string | undefined; branch?: string | undefined },
      ) => Promise<void>)
    | undefined;
  /**
   * Optional fold-back callback invoked when the Brain advises folding a
   * speculative phase back to the last passing checkpoint (`session_branch`
   * fold-back) after 2+ consecutive verification regressions.
   */
  onFoldFailedAttempt?:
    | ((
        phase: PhaseNode,
        failure: string,
        consecutiveFailures: number,
        env?: { cwd?: string | undefined; branch?: string | undefined },
      ) => Promise<void>)
    | undefined;
  /**
   * Optional merge-conflict resolver. Called when a phase worktree conflicts
   * during squash-merge into the base branch. `info.cwd` points to the base
   * working tree where conflict markers exist; the resolver should clean those
   * markers and return `true`. On success the merge is committed; otherwise
   * the merge is aborted and the worktree is kept in `needs-review`.
   * If undefined, conflicts keep the old parked-for-review behavior.
   */
  resolveConflict?:
    | ((phase: PhaseNode, info: { conflictFiles: string[]; cwd: string }) => Promise<boolean>)
    | undefined;
  /** Session that owns this Goal run, captured at start rather than read after tab switches. */
  sessionId?: string | undefined;
  /** Optional global Brain arbiter for the policy, decision, and escalation layer. */
  brain?: BrainArbiter | undefined;
  /** Persist budget consumption before launching a budgeted task. */
  onTaskAdmission?: (() => Promise<void>) | undefined;
  onIntegration?: (() => Promise<void>) | undefined;
  /** Called when a phase completes. */
  onPhaseComplete?: ((phase: PhaseNode) => void) | undefined;
  /** Called when a phase fails. */
  onPhaseFail?: ((phase: PhaseNode, error: Error) => void) | undefined;
  /** Called after a task status transition so hosts can durably checkpoint it. */
  onTaskUpdate?: ((phase: PhaseNode, task: TaskNode) => void) | undefined;
  /** Verify the fully merged base tree before graph completion is announced. */
  verifyGoal?:
    | ((
        graph: PhaseGraph,
        /** The checkout of a repair; the combined tree itself when absent. */
        env?: { cwd?: string | undefined; branch?: string | undefined },
      ) => Promise<import('./checkout-verifier.js').GoalCheckoutVerification>)
    | undefined;
  /**
   * Optional repair of a failed final check, as often as `maxVerifyAttempts`
   * allows. It works in `env`, and is merged only after the check passes there.
   * Resolves to the agent's closing words, shown when the Goal still fails.
   */
  repairGoal?:
    | ((
        failure: string,
        attempt: number,
        env?: { cwd?: string | undefined; branch?: string | undefined },
      ) => Promise<string>)
    | undefined;
  /** Called on every tick in autonomous mode. */
  onTick?: ((ctx: { activePhases: PhaseNode[]; readyPhases: PhaseNode[] }) => void) | undefined;
}

// ─── Goal Options ──────────────────────────────────────────────────────

export interface GoalOptions {
  /** Maximum number of parallel phases. */
  maxConcurrentPhases?: number | undefined;
  /** Maximum number of parallel tasks within a phase. */
  maxConcurrentTasks?: number | undefined;
  /** Retry count for failed tasks. */
  maxRetries?: number | undefined;
  /**
   * Maximum number of repair attempts after the verification gate fails.
   * Total verification runs = maxVerifyAttempts + 1: the first run plus one
   * rerun after each repair. Defaults to 2. Has no effect without `verifyPhase`.
   */
  maxVerifyAttempts?: number | undefined;
  /** Autonomous mode: automatically advance as phases complete. */
  autonomous?: boolean | undefined;
  /** Delay between phases in milliseconds. */
  phaseDelayMs?: number | undefined;
  /**
   * Stop starting phases once one fails. When false, phases that do not depend
   * on the failed one still run; the goal itself ends as failed either way.
   */
  stopOnFailure?: boolean | undefined;
  /**
   * Per-task timeout in milliseconds. A single task exceeding this
   * is marked failed and `phase.taskTimedOut` is emitted.
   * Defaults to 600_000 (10 min). Set to 0 to disable.
   */
  taskTimeoutMs?: number | undefined;
  /** Event bus */
  events?: import('@wrongstack/contracts/kernel/events').EventBus | undefined;
  /**
   * Optional git-worktree manager. When provided, each phase runs in its own
   * isolated worktree and branch, then is squash-merged back into the base
   * branch in order. Without it, behavior is unchanged and uses the shared working tree.
   */
  worktrees?: import('@wrongstack/worktree').WorktreeManager | undefined;
}

// ─── Phase Filter / Sort ────────────────────────────────────────────────────

export interface PhaseFilter {
  status?: PhaseStatus[] | undefined;
  priority?: PhaseNode['priority'][] | undefined;
}

export interface PhaseSort {
  field: 'priority' | 'createdAt' | 'startedAt' | 'completedAt';
  direction: 'asc' | 'desc';
}

// ─── Phase Template ─────────────────────────────────────────────────────────

export interface PhaseTemplate {
  name: string;
  description: string;
  priority: PhaseNode['priority'];
  estimateHours: number;
  parallelizable: boolean;
  /** Task templates to create automatically. */
  taskTemplates?: Array<{
    title: string;
    description: string;
    type: import('@wrongstack/contracts/types/task-graph').TaskType;
    priority: import('@wrongstack/contracts/types/task-graph').TaskPriority;
    estimateHours: number;
    tags?: string[] | undefined;
    /** Intra-phase dependencies referenced by taskTemplate index or title. */
    dependsOn?: Array<number | string> | undefined;
  }>;
}
