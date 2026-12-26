import type {
  KanbanAgentAssignment,
  KanbanManagementState,
  KanbanSupervisorConfig,
} from './supervision-types.js';
import type { KanbanCheckType, KanbanRetryPolicy } from './task-policy-types.js';
import type {
  KanbanAtomicityAssessment,
  KanbanBoardAtomicityPolicy,
  KanbanCompletionGatePolicy,
  KanbanExpectedFileChange,
  KanbanTaskPark,
  KanbanVerificationReport,
} from './verification-types.js';

/**
 * Project-scoped multi-kanban data model.
 *
 * Boards are owned by the project Kanban server and persisted in its SQLite
 * database. Client processes access them only through IPC.
 * The model is intentionally provider-free: LLMs can manipulate kanban data
 * through tools, but core CRUD stays deterministic and file-based.
 */
export type KanbanTaskPriority = 'critical' | 'high' | 'medium' | 'low';
/** Kind of work a task represents (mirrors core's TaskType). Optional/persisted;
 *  when unset it is inferred at task-graph export from the title/description. */
export type KanbanTaskType = 'feature' | 'bugfix' | 'refactor' | 'docs' | 'test' | 'chore';

export type KanbanTaskStatus =
  | 'pending'
  | 'ready'
  | 'in_progress'
  | 'blocked'
  | 'review'
  | 'completed'
  | 'failed'
  | 'archived';

export type KanbanTaskQueueBucket =
  | 'claimable'
  | 'stage_blocked'
  | 'detail_incomplete'
  | 'dependency_blocked'
  | 'queued'
  | 'queued_expired'
  | 'running_live'
  | 'running_expired'
  | 'running_no_lease'
  | 'review'
  | 'failed_retryable'
  | 'failed_terminal'
  | 'completed'
  | 'archived'
  | 'not_dispatchable';

export interface KanbanTaskQueueClassification {
  bucket: KanbanTaskQueueBucket;
  reasons: string[];
  claimable: boolean;
  managedStage?: KanbanLifecycleStage | undefined;
}

export interface KanbanQueueClassificationSummary {
  counts: Record<KanbanTaskQueueBucket, number>;
  diagnostics: Array<{
    boardId: string;
    taskId: string;
    bucket: KanbanTaskQueueBucket;
    reasons: string[];
    managedStage?: KanbanLifecycleStage | undefined;
  }>;
}

export interface KanbanDecompositionSubtask {
  title: string;
  description?: string | undefined;
  /** Free-text success criteria; mapped to KanbanCheck[] on apply. */
  successCriteria?: string[] | undefined;
  expectedFileChanges?: KanbanExpectedFileChange[] | undefined;
  /** Intra-proposal DAG edges: indexes of proposal subtasks this one depends on. */
  dependsOnIndex?: number[] | undefined;
}

/**
 * Latest decomposition proposal for a task, persisted ON the task so every
 * `{board}` broadcast carries the full approval state for the WebUI.
 */
export interface KanbanDecompositionProposal {
  id: string;
  taskId: string;
  status: 'proposed' | 'approved' | 'rejected' | 'applied';
  mode: 'auto' | 'approval';
  proposedSubtasks: KanbanDecompositionSubtask[];
  rationale?: string | undefined;
  proposedAt: string;
  proposedBy?: string | undefined;
  resolvedAt?: string | undefined;
  resolvedBy?: string | undefined;
  resolutionReason?: string | undefined;
  appliedChildTaskIds?: string[] | undefined;
}

/** How a Kanban scope violation is handled at execution time. */
export type KanbanBoundaryEnforcement = 'confirm' | 'block';

/** Policy for tools whose filesystem effects cannot be proven from structured paths. */
export type KanbanBoundaryShellAccess = 'allow' | 'confirm' | 'block';

/** Human-readable selector kind. All selector paths are project-root relative. */
export type KanbanBoundarySelectorKind = 'file' | 'directory' | 'package' | 'glob';

export type KanbanBoundaryAccess = 'read' | 'write' | 'read_write';

/** A file, directory, workspace package, or glob admitted/denied by a boundary policy. */
export interface KanbanBoundarySelector {
  kind: KanbanBoundarySelectorKind;
  /** Project-root-relative path. `package` is a semantic directory selector. */
  path: string;
  access: KanbanBoundaryAccess;
  note?: string | undefined;
}

/**
 * Board/task filesystem boundary. Board and task policies are both evaluated;
 * a task can narrow its board's scope but cannot silently widen it.
 */
export interface KanbanBoundaryPolicy {
  enabled: boolean;
  enforcement: KanbanBoundaryEnforcement;
  /** Shell and opaque filesystem tools need an explicit policy. */
  shellAccess: KanbanBoundaryShellAccess;
  /** Empty allow means "no allowlist" so deny-only policies remain useful. */
  allow: KanbanBoundarySelector[];
  deny?: KanbanBoundarySelector[] | undefined;
}

export type KanbanCheckStatus = 'pending' | 'passed' | 'failed' | 'skipped';
/**
 * Post-execution check result status.
 * Unlike `KanbanCheckStatus`, 'pending' is inapplicable because this
 * always represents a completed verification run, and 'error' captures
 * runtime failures that did not produce a deterministic outcome.
 */
export type KanbanCheckReportStatus = 'passed' | 'failed' | 'skipped' | 'error';

export type KanbanLinkType =
  | 'issue'
  | 'pr'
  | 'doc'
  | 'commit'
  | 'design'
  | 'file'
  | 'url'
  | 'other';

export type KanbanGoalMetricStatus = 'pending' | 'met' | 'missed' | 'waived';

/**
 * Which way a goal metric counts as "met".
 * - `at_least` (default): met when `current >= target` — coverage, feature count.
 * - `at_most`: met when `current <= target` — error rate, cost ceiling, latency,
 *   open-bug count. Omitting `direction` means `at_least`, so existing boards
 *   are unaffected.
 */
export type KanbanGoalMetricDirection = 'at_least' | 'at_most';

export type KanbanManualActivityKind =
  | 'decision'
  | 'attempt'
  | 'result'
  | 'blocker'
  | 'observation';

export type KanbanManualActivityOutcome =
  | 'succeeded'
  | 'failed'
  | 'partial'
  | 'skipped'
  | 'unknown';

export interface RecordKanbanTaskActivityInput {
  kind: KanbanManualActivityKind;
  summary: string;
  outcome?: KanbanManualActivityOutcome | undefined;
  details?: string | undefined;
}

/** Escalation mode for a single check that cannot be deterministically verified. */
export type KanbanCheckEscalationMode = 'none' | 'agent' | 'council';

export interface KanbanCheck {
  id: string;
  description: string;
  type: KanbanCheckType;
  status: KanbanCheckStatus;
  checkedBy?: string | undefined;
  checkedAt?: string | undefined;
  notes?: string | undefined;
  /**
   * Escalation mode for this check. 'none' (default) means this check's
   * type must have a deterministic verifier. 'agent' or 'council' delegates
   * to an LLM-based verifier that must still produce concrete evidence.
   */
  escalation?: KanbanCheckEscalationMode | undefined;
}

export interface KanbanLink {
  url: string;
  title?: string | undefined;
  type: KanbanLinkType;
}

export interface KanbanNote {
  id: string;
  author: string;
  content: string;
  createdAt: string;
}

export interface KanbanEvent {
  id: string;
  boardId: string;
  type: string;
  ts: string;
  taskId?: string | undefined;
  actor?: string | undefined;
  /** Session that initiated or observed this task mutation. */
  sessionId: string;
  before?: unknown;
  after?: unknown;
  correlationId?: string | undefined;
  subagentId?: string | undefined;
  runTaskId?: string | undefined;
  note?: string | undefined;
}

/**
 * Board-level history entry — survives board deletion.
 *
 * Unlike per-board KanbanEvent rows (which live in `<boardId>.events.jsonl` /
 * the `kanban_events` table and are destroyed when the board is deleted), the
 * board history is a global, append-only log. It records the lifecycle of
 * every board in the project: creation, updates, duplication, lifecycle
 * adoption, and deletion. After a board is deleted, its history entries remain
 * so an operator can still see "this board existed, was created on X, deleted
 * on Y."
 */
export interface KanbanBoardHistoryEntry {
  id: string;
  boardId: string;
  /** Snapshot of the board title at the time of the event (boards can be renamed). */
  boardTitle: string;
  type: string;
  ts: string;
  actor?: string | undefined;
  note?: string | undefined;
  /** Structured details about the change (which fields were updated, source/target ids, etc.). */
  after?: unknown;
}

/** Request-scoped identity copied into durable Kanban activity events. */
export interface KanbanEventContext {
  actor?: string | undefined;
  /**
   * Set by a surface only a person operates (WebUI, TUI panel, `/kanban`, a
   * signed-in HQ), in code. Never take it from tool, MCP or request input.
   */
  origin?: 'person' | undefined;
  /**
   * Session that owns this mutation. Required: every durable Kanban event is
   * attributed to the session that caused it, so "show this tab's board
   * activity" and "stop this session's work" have a key to filter on. A
   * mutation with no owning session is rejected at event-creation time, so a
   * caller that cannot name one is a wiring bug, not a tolerated case.
   */
  sessionId: string;
  correlationId?: string | undefined;
  /** Human or system explanation for why this mutation happened. */
  note?: string | undefined;
  /**
   * Fencing token for ownership-checked writes. When set, the mutation is
   * applied only if the task's current `assignment.leaseId` matches — checked
   * inside the board mutation lock so a recovered-and-reassigned task cannot
   * be overwritten by a stale owner. Omit to preserve legacy unconditional
   * behavior.
   */
  expectedLeaseId?: string | undefined;
  /** Background manager fence, checked inside the owner transaction. */
  expectedManagementToken?: string | undefined;
  expectedManagementTaskVersions?: Record<string, string> | undefined;
}

/** Task-scoped file telemetry folded into the durable Kanban activity ledger. */
export interface KanbanTaskFileActivityInput {
  operation: 'create' | 'read' | 'update' | 'delete' | 'rename';
  filePath: string;
  sessionId: string;
  agentId: string;
  agentName: string;
  provider: string;
  model: string;
  toolName: string;
  toolUseId: string;
  durationMs?: number | undefined;
  fileSize?: number | undefined;
  lines?: number | undefined;
  bytes?: number | undefined;
}

export interface KanbanGoalMetric {
  id: string;
  name: string;
  status: KanbanGoalMetricStatus;
  target?: string | number | undefined;
  current?: string | number | undefined;
  direction?: KanbanGoalMetricDirection | undefined;
  unit?: string | undefined;
  notes?: string | undefined;
  /** Set when a person, not an agent, set `status` to `waived`. */
  waivedBy?: 'person' | undefined;
  updatedAt?: string | undefined;
}

export interface KanbanTaskChainRef {
  chainId: string;
  order: number;
  previousTaskId?: string | undefined;
  nextTaskId?: string | undefined;
}

export interface KanbanTaskOrigin {
  system: string;
  /** Last mirrored source values, used to preserve independently enriched cards. */
  sourceDescription?: string | undefined;
  sourcePriority?: KanbanTaskPriority | undefined;
  sourceDependencyTaskIds?: string[] | undefined;
  graphId?: string | undefined;
  phaseId?: string | undefined;
  taskId?: string | undefined;
  /** Requirement within specId implemented by this task (not the spec id itself). */
  specRequirementId?: string | undefined;
  specId?: string | undefined;
}

export interface KanbanRequirementScope {
  graphId: string;
  specId: string;
  sourceSystem: string;
  requirementIds: string[];
  updatedAt: string;
}

export type KanbanLifecycleStage = 'backlog' | 'todo' | 'running' | 'review' | 'done';

export interface KanbanLifecycleColumns {
  backlog: string;
  todo: string;
  running: string;
  review: string;
  done: string;
}

export interface KanbanBoardLifecyclePolicy {
  /** Legacy boards retain unrestricted/custom projection behavior. */
  mode: 'legacy' | 'managed';
  /** Explicit roles avoid unreliable inference from column titles or task status. */
  columns: KanbanLifecycleColumns;
  /** Audit metadata set when a legacy board adopts the managed lifecycle. */
  adoptedAt?: string | undefined;
  adoptedBy?: string | undefined;
  adoptionComment?: string | undefined;
  /** Review cards older than this are surfaced by Kanban Cleaner. */
  staleReviewAfterMs?: number | undefined;
  /**
   * Whether a passing verification accepts the card into Done on its own.
   *
   * `undefined` means enabled — the historical behavior, kept so adopting this
   * field changes nothing for existing boards. Set `false` on a board that
   * wants a human (or a reviewer agent) to make the final call: verification
   * still runs and still persists its report, but the card waits in Review for
   * an explicit `transitionTask`.
   *
   * This never loosens the gate. A failing or missing verdict cannot reach
   * Done regardless of this setting — see `validateDefinitionOfDone`.
   */
  autoAccept?: boolean | undefined;
}

export interface KanbanLifecycleTransition {
  from?: KanbanLifecycleStage | undefined;
  to: KanbanLifecycleStage;
  at: string;
  actor: string;
  action?: string | undefined;
  comment?: string | undefined;
  attachment?: KanbanLink | undefined;
}

export interface KanbanTaskLifecycle {
  currentStage: KanbanLifecycleStage;
  stageEnteredAt: string;
  /** Authoritative board-local ledger; persisted atomically with the card. */
  history: KanbanLifecycleTransition[];
}

export interface KanbanTask {
  id: string;
  title: string;
  description?: string | undefined;
  dueDate?: string | undefined;
  columnId: string;
  order: number;
  priority: KanbanTaskPriority;
  /** Kind of work (feature/bugfix/…); persisted when set, else inferred on export. */
  type?: KanbanTaskType | undefined;
  status: KanbanTaskStatus;
  assignedAgent?: string | undefined;
  assignee?: string | undefined;
  assignment?: KanbanAgentAssignment | undefined;
  dependsOn?: string[] | undefined;
  chain?: KanbanTaskChainRef | undefined;
  parentTaskId?: string | undefined;
  childTaskIds?: string[] | undefined;
  mergedIntoTaskId?: string | undefined;
  mergedFromTaskIds?: string[] | undefined;
  origin?: KanbanTaskOrigin | undefined;
  successCriteria?: KanbanCheck[] | undefined;
  goalMetrics?: KanbanGoalMetric[] | undefined;
  labels?: string[] | undefined;
  createdAt: string;
  updatedAt: string;
  completedAt?: string | undefined;
  /** The `completedAt` a person's Done was given for; see `isDoneByPerson`. */
  doneByPersonAt?: string | undefined;
  estimatedHours?: number | undefined;
  actualHours?: number | undefined;
  /**
   * Sprint 3: durable task-level retry policy that survives claim/release cycles.
   * Set during assignTask, used as fallback when assignment.retryPolicy is absent.
   */
  retryPolicy?: KanbanRetryPolicy | undefined;
  /**
   * Sprint 3: durable task-level cost ceiling that survives claim/release cycles.
   * Set during assignTask, used as fallback when assignment.costCeilingUsd is absent.
   */
  costCeilingUsd?: number | undefined;
  links?: KanbanLink[] | undefined;
  notes?: KanbanNote[] | undefined;
  lifecycle?: KanbanTaskLifecycle | undefined;
  /** Additional task-level boundary; always evaluated together with the board boundary. */
  boundary?: KanbanBoundaryPolicy | undefined;
  /**
   * Verification: when true, this task requires atomic decomposition into child
   * tasks with explicit success criteria, formal verification before completion,
   * and blocks review→done until verifyTaskCompletion() passes.
   * Default false. Only set explicitly via split_atomic or update_task.
   */
  atomic?: boolean | undefined;
  /**
   * Expected file changes for this task. When set, the verifier checks that
   * the actual git diff between start and completion matches these expectations.
   * Each entry declares a path and what operation is expected.
   */
  expectedFileChanges?: KanbanExpectedFileChange[] | undefined;
  /**
   * Immutable verification report written by verifyTaskCompletion().
   * Persisted atomically with the board mutation so it is never partially written.
   * Once populated, it is the single source of truth for this task's verification.
   */
  verificationReport?: KanbanVerificationReport | undefined;
  /**
   * Latest deterministic atomicity assessment. Advisory metadata: it never
   * changes the `atomic` flag's meaning and is only enforced when the board's
   * atomicity policy mode is 'enforce'.
   */
  atomicityAssessment?: KanbanAtomicityAssessment | undefined;
  /** Latest decomposition proposal lifecycle for this task. */
  decomposition?: KanbanDecompositionProposal | undefined;
  /**
   * How many times the completion gate has refused this card, across
   * assignments. Distinct from `assignment.attempt`, which counts worker
   * dispatches: a card can be dispatched once and refused three times, or
   * dispatched three times and refused once. Reset by a passing verification.
   */
  verificationAttempts?: number | undefined;
  /**
   * Set when the refusal budget ran out. Present means "retrying this
   * unchanged is pointless" — see {@link KanbanTaskPark}.
   */
  park?: KanbanTaskPark | undefined;
}

export interface KanbanColumn {
  id: string;
  title: string;
  description?: string | undefined;
  color?: string | undefined;
  order: number;
  wipLimit?: number | undefined;
}

export interface KanbanBoardPresence {
  /** Stable identity inside a board: one row per session + agent pair. */
  id: string;
  sessionId: string;
  agentId: string;
  agentName?: string | undefined;
  taskId?: string | undefined;
  runTaskId?: string | undefined;
  firstSeenAt: string;
  lastSeenAt: string;
  /** Presence is considered active until this deadline; readers recompute `active`. */
  activeUntil: string;
  active: boolean;
}

/**
 * Board kind classifies the purpose and lifecycle of a board.
 * - `project`: durable, user-facing planning board (default for legacy boards)
 * - `session_mirror`: ephemeral board auto-created by session-kanban mirror
 * - `sdd_mirror`: board created by an SDD run
 * - `import`: board created from a task-graph import
 * - `archive`: board that has been archived and should be excluded from default queries
 */
export type KanbanBoardKind = 'project' | 'session_mirror' | 'sdd_mirror' | 'import' | 'archive';

/**
 * Retention policy for automatic board cleanup.
 * - `keep`: never auto-archive or delete (default for project boards)
 * - `archive_after_ttl`: hide from default queries after TTL elapses
 * - `delete_after_ttl`: permanently delete after TTL elapses
 */
export interface KanbanBoardRetentionPolicy {
  mode: 'keep' | 'archive_after_ttl' | 'delete_after_ttl';
  ttlMs?: number | undefined;
  /** Set when the board was actually archived by the retention job. */
  archivedAt?: string | undefined;
  /**
   * Delete this board this long after `archivedAt`. Opt-in with no default:
   * an archive exists so the history survives, so nothing is deleted unless a
   * board asks for it.
   *
   * Without this, `archive` is a terminal state — the retention job cannot
   * revisit an archived board, so archives accumulate with no ceiling and a
   * `delete_after_ttl` board that archived first could never be deleted at
   * all. See `pruneSessionBoards`.
   */
  purgeAfterArchiveMs?: number | undefined;
}

export interface KanbanBoard {
  id: string;
  title: string;
  description?: string | undefined;
  tags?: string[] | undefined;
  /** Board kind — used by queue/health filtering. Defaults to `project` during normalization. */
  kind?: KanbanBoardKind | undefined;
  /** Automatic retention policy. Session mirrors default to `archive_after_ttl`. */
  retention?: KanbanBoardRetentionPolicy | undefined;
  columns: KanbanColumn[];
  tasks: KanbanTask[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string | undefined;
  generatedBy?: string | undefined;
  /** Canonical requirement scope declared by the imported task graph. */
  requiredRequirementIds?: string[] | undefined;
  /** Per-graph scope ledger; prevents independent mirrors from overwriting each other. */
  requirementScopes?: KanbanRequirementScope[] | undefined;
  /** Quiet health/reconciliation policy for this board. */
  supervisor?: KanbanSupervisorConfig | undefined;
  management?: KanbanManagementState | undefined;
  /** Opt-in strict Kanban Agent lifecycle policy. */
  lifecycle?: KanbanBoardLifecyclePolicy | undefined;
  /** Project-resource ceiling applied to every task agent on this board. */
  boundary?: KanbanBoundaryPolicy | undefined;
  /** Atomicity assessment/decomposition policy for tasks on this board. */
  atomicity?: KanbanBoardAtomicityPolicy | undefined;
  /** Completion-gate policy; defaults resolved by resolveGateEnforcement(). */
  completionGate?: KanbanCompletionGatePolicy | undefined;
  /** Goodhart-safe objective/impact/guardrail/evidence graph for autonomous work. */
  contractGraph?: import('./types-contract-graph.js').KanbanContractGraph | undefined;
  /** Sessions and agents that recently read or mutated this board. */
  presence?: KanbanBoardPresence[] | undefined;
  version: number;
  /** Per-write mutation counter for optimistic locking.
   *  Incremented atomically inside `mutateBoard` on every successful write.
   *  Unlike `version` (the immutable schema marker), `revision` changes
   *  on every mutation and is used for stale-write detection. */
  revision?: number | undefined;
  /** Wall-clock timestamp of the most recent successful task dispatch.
   *  Set atomically when a task transitions to `running` (via
   *  `updateTaskAssignment` or claim). Cached here so `getKanbanQueueHealth`
   *  can read it without scanning the entire event log. */
  lastDispatchedAt?: string | undefined;
  /** Wall-clock timestamp of the most recent stale-assignment recovery.
   *  Set atomically by `recoverStaleTaskAssignments`. Cached here so
   *  `getKanbanQueueHealth` can read it without scanning the event log. */
  lastStaleRecoveredAt?: string | undefined;
}

export interface KanbanBoardMeta {
  id: string;
  title: string;
  description?: string | undefined;
  columnCount: number;
  taskCount: number;
  completedTaskCount: number;
  tags?: string[] | undefined;
  kind?: KanbanBoardKind | undefined;
  retention?: KanbanBoardRetentionPolicy | undefined;
  presence?: KanbanBoardPresence[] | undefined;
  createdAt: string;
  updatedAt: string;
  lastActivity?: string | undefined;
}

export type KanbanBoardSummary = Pick<
  KanbanBoard,
  | 'id'
  | 'title'
  | 'description'
  | 'tags'
  | 'kind'
  | 'retention'
  | 'createdAt'
  | 'updatedAt'
  | 'presence'
> & {
  columnCount: number;
  taskCount: number;
  completedTaskCount: number;
  lastActivity?: string | undefined;
};
export type {
  KanbanAgentAssignment,
  KanbanExecutionRouting,
  KanbanManagementReview,
  KanbanManagementState,
  KanbanModelRoutingMode,
  KanbanRecoveryMode,
  KanbanRecoveryPolicy,
  KanbanSupervisorConfig,
  KanbanSupervisorMode,
  KanbanSupervisorSnapshot,
  KanbanSupervisorStatus,
} from './supervision-types.js';
export type {
  KanbanAgentRunStatus,
  KanbanCheckType,
  KanbanRetryPolicy,
} from './task-policy-types.js';
export type {
  AtomicityRuleSetConfig,
  AtomicityVerdict,
  KanbanAtomicityAssessment,
  KanbanAtomicityCriterionResult,
  KanbanBackingRef,
  KanbanBoardAtomicityPolicy,
  KanbanCompletionGateEnforcement,
  KanbanCompletionGatePolicy,
  KanbanExpectedFileChange,
  KanbanTaskPark,
  KanbanVerificationAttachment,
  KanbanVerificationBaseline,
  KanbanVerificationCheckResult,
  KanbanVerificationFileScope,
  KanbanVerificationReport,
  KanbanVerificationSubtasks,
} from './verification-types.js';
