/**
 * Loom pipelines in the WebUI and desktop (design `docs/designs/loom-design.md` §8).
 *
 * The server is a reader: it serves the library, the run journals and live
 * journal lines. Every change to a run (start, resume, pause, cancel, retry,
 * approve) is carried out by a `wstack loom` process, so trust approval, leases
 * and tool grants stay in one place.
 *
 * Client → server:
 * - `loom.state.get`: library, runs and waiting approvals (`loom.state`).
 * - `loom.pipeline.get {ref}`: one pipeline's graph and inputs (`loom.pipeline`).
 * - `loom.run.get {runId}`: one run with its graph and journal (`loom.run.snapshot`).
 * - `loom.run.start {ref, inputs, allow?}`, `loom.run.resume|pause|cancel {runId}`,
 *   `loom.run.retry {runId, node?}`, `loom.run.approve {runId, approvalSeq, choice}`
 *   (and `loom.run.skip`, see loom-library.ts):
 *   answered by `loom.run.action`.
 *
 * Chat (a browser conversation driving runs bound to one session):
 * - `loom.chat.list {sessionId, token}`,
 *   `loom.chat.start {sessionId, token, requestId, ref, inputs}`,
 *   `loom.chat.approve {sessionId, token, runId, approvalSeq, choice}`:
 *   answered by `loom.chat.state {sessionId, token, runs}` (also for a
 *   duplicate `requestId`, so a retried start is idempotent).
 *
 * Server → client (project-wide, never session-stamped):
 * - `loom.state` again whenever a run's status changes.
 * - `loom.run.event {runId, event}` for every journal line of a live run.
 * - `loom.error {request, message}` when a request cannot be served.
 *
 * Correlation: a request may carry a `token`; every direct reply to it
 * (`loom.state`, `loom.pipeline`, `loom.run.snapshot`, `loom.run.action`,
 * `loom.chat.state`, the library replies and `loom.error`) echoes it back.
 * The generic `requestId` stamp stays the chat-echo key, not a Loom choice.
 *
 * Browser-safe: no Node imports.
 */

export const CLIENT_LOOM_MESSAGE_TYPES = [
  'loom.state.get',
  'loom.pipeline.get',
  'loom.run.get',
  'loom.run.start',
  'loom.run.resume',
  'loom.run.pause',
  'loom.run.cancel',
  'loom.run.retry',
  'loom.run.approve',
  'loom.chat.list',
  'loom.chat.start',
  'loom.chat.approve',
] as const;

export const SERVER_LOOM_MESSAGE_TYPES = [
  'loom.state',
  'loom.pipeline',
  'loom.run.snapshot',
  'loom.run.event',
  'loom.run.progress',
  'loom.run.action',
  'loom.chat.state',
  'loom.error',
] as const;

export type LoomRunStatus =
  | 'running'
  | 'waiting'
  | 'success'
  | 'failure'
  | 'cancelled'
  | 'interrupted';

export interface LoomLibraryEntry {
  kind: 'pipeline' | 'profile' | 'prompt';
  /** `tier:id`. */
  ref: string;
  tier: 'bundled' | 'user' | 'project';
  id: string;
  title?: string | undefined;
  description?: string | undefined;
  tags?: string[] | undefined;
  /** Project items run only after `wstack loom trust`. */
  trusted?: boolean | undefined;
}

export interface LoomRunSummary {
  runId: string;
  pipelineId: string;
  status: LoomRunStatus;
  /** A process holds the run's lock right now. */
  live: boolean;
  trigger: { kind: string; detail?: string | undefined };
  createdAt: string;
  updatedAt: string;
  costUsd?: number | undefined;
  error?: { kind: string; message: string } | undefined;
  /** Set on child runs (pipeline/map nodes). */
  parentRunId?: string | undefined;
}

export interface LoomApprovalView extends LoomChatApprovalView {
  runId: string;
  pipelineId: string;
}

export interface LoomState {
  /** False when this host cannot run `wstack loom` (no usable CLI). */
  available: boolean;
  unavailableReason?: string | undefined;
  library: LoomLibraryEntry[];
  runs: LoomRunSummary[];
  approvals: LoomApprovalView[];
}

export interface LoomGraphNode {
  id: string;
  type: string;
  description?: string | undefined;
}

export interface LoomGraphEdge {
  from: string;
  to: string;
  when?: string | undefined;
  loopMax?: string | number | undefined;
}

export interface LoomGraph {
  entry: string;
  nodes: LoomGraphNode[];
  edges: LoomGraphEdge[];
}

export interface LoomInputView {
  name: string;
  type: string;
  required: boolean;
  default?: unknown;
  description?: string | undefined;
}

export interface LoomPipelineView {
  ref: string;
  graph: LoomGraph;
  inputs: LoomInputView[];
  /** Validation problems, formatted. */
  issues: string[];
}

/** One journal line, with large values cut by the server. */
export interface LoomEventView {
  seq: number;
  at: string;
  type: string;
  [key: string]: unknown;
}

export type LoomProgressKind = 'text' | 'tool' | 'tool_result' | 'result' | 'system';

/** One short line of live child progress, summarised from stream-json. */
export interface LoomProgressLine {
  at: string;
  /** Absolute byte offset of the source stream-json line; orders lines in one attempt. */
  seq: number;
  /** Journal seq of `node.spawned`; orders attempts across the run. */
  order: number;
  node: string;
  attempt: number;
  kind: LoomProgressKind;
  text: string;
  /** The tool name for `tool`/`tool_result` lines. */
  name?: string | undefined;
  /** False when a tool result reported an error. */
  ok?: boolean | undefined;
}

export interface LoomRunSnapshot {
  run: LoomRunSummary;
  graph: LoomGraph;
  events: LoomEventView[];
  /** True when older journal lines were left out. */
  truncated: boolean;
  /** Live progress of the node that is running now, newest last. */
  progress?: LoomProgressLine[] | undefined;
}

export interface LoomRunProgressFrame {
  runId: string;
  lines: LoomProgressLine[];
}

export interface LoomRunEventFrame {
  runId: string;
  event: LoomEventView;
}

export type LoomRunAction = 'start' | 'resume' | 'pause' | 'cancel' | 'retry' | 'approve' | 'skip';

export interface LoomRunActionResult {
  action: LoomRunAction;
  runId: string;
  ok: boolean;
  message: string;
}

// ---------------------------------------------------------------------------
// Chat: a browser conversation driving Loom runs bound to one session
// (`loom.chat.list|start|approve` → `loom.chat.state`).

/** The engine's statuses plus the chat-only launch states. */
export type LoomChatRunStatus = LoomRunStatus | 'starting' | 'start-failed';

/** The approval a chat run is parked on; `seq` is the stale-approval fence. */
export interface LoomChatApprovalView {
  /** Journal seq of the current `approval.requested`; a stale answer is refused. */
  seq: number;
  node: string;
  message: string;
  options: string[];
  /** ISO time after which the approval decides itself, when the node sets a timeout. */
  expiresAt?: string | undefined;
}

export interface LoomCheckAttempt {
  step: string;
  attempt: number;
  outcome: 'passed' | 'failed' | 'skipped';
  exitCode?: number | undefined;
}

export interface LoomChatRunView {
  /** Absent on older hosts. Never infer the initiator from a pipeline name. */
  startedBy?: 'agent' | 'user' | undefined;
  workRef?: string | undefined;
  maxCostUsd?: number | undefined;
  /** Most recent direct check attempts; omitted if evidence is unavailable. */
  checks?: LoomCheckAttempt[] | undefined;
  earlierChecks?: number | undefined;
  runId: string;
  ref: string;
  status: LoomChatRunStatus;
  /** Why a start failed, or the run's failure message. */
  message?: string | undefined;
  approval?: LoomChatApprovalView | undefined;
  /** The pipeline output of a finished run, as one bounded string. */
  result?: string | undefined;
  /** Model spend of the run so far, from its totals. */
  costUsd?: number | undefined;
  /** Wall clock from the first to the last journal line, in ms. */
  elapsedMs?: number | undefined;
  /** When the run was created and when it last changed (ISO). */
  startedAt?: string | undefined;
  updatedAt?: string | undefined;
}

export interface LoomChatState {
  sessionId: string;
  /** The UI correlation token of the request; absent on pushed updates. */
  token?: string | undefined;
  runs: LoomChatRunView[];
  /** Older runs of this conversation exist but were cut from the list. */
  truncated?: boolean | undefined;
}

/** Most journal lines a snapshot carries; the newest are kept. */
export const LOOM_SNAPSHOT_MAX_EVENTS = 2_000;
/** Most live progress lines a snapshot or one frame carries; the newest are kept. */
export const LOOM_SNAPSHOT_MAX_PROGRESS = 200;
/** Longest string a journal value keeps in a frame. */
export const LOOM_FRAME_MAX_STRING = 4_000;

// ---------------------------------------------------------------------------
// Parsing (frames come from the network: keep only well-formed parts)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

const STATUSES: ReadonlySet<string> = new Set([
  'running',
  'waiting',
  'success',
  'failure',
  'cancelled',
  'interrupted',
]);

function parseRun(raw: unknown): LoomRunSummary | null {
  if (!isRecord(raw)) return null;
  const runId = str(raw['runId']);
  const pipelineId = str(raw['pipelineId']);
  const status = str(raw['status']);
  if (!runId || !pipelineId || !status || !STATUSES.has(status)) return null;
  const trigger = isRecord(raw['trigger']) ? raw['trigger'] : {};
  const error = isRecord(raw['error']) ? raw['error'] : undefined;
  return {
    runId,
    pipelineId,
    status: status as LoomRunStatus,
    live: raw['live'] === true,
    trigger: { kind: str(trigger['kind']) ?? 'manual', detail: str(trigger['detail']) },
    createdAt: str(raw['createdAt']) ?? '',
    updatedAt: str(raw['updatedAt']) ?? '',
    costUsd:
      typeof raw['costUsd'] === 'number' && Number.isFinite(raw['costUsd']) && raw['costUsd'] >= 0
        ? raw['costUsd']
        : undefined,
    error: error
      ? { kind: str(error['kind']) ?? 'error', message: str(error['message']) ?? '' }
      : undefined,
    parentRunId: str(raw['parentRunId']),
  };
}

function parseGraph(raw: unknown): LoomGraph {
  if (!isRecord(raw)) return { entry: '', nodes: [], edges: [] };
  const nodes: LoomGraphNode[] = [];
  for (const n of Array.isArray(raw['nodes']) ? raw['nodes'] : []) {
    if (isRecord(n) && str(n['id']) && str(n['type'])) {
      nodes.push({
        id: n['id'] as string,
        type: n['type'] as string,
        description: str(n['description']),
      });
    }
  }
  const edges: LoomGraphEdge[] = [];
  for (const e of Array.isArray(raw['edges']) ? raw['edges'] : []) {
    if (isRecord(e) && str(e['from']) && str(e['to'])) {
      const loopMax = e['loopMax'];
      edges.push({
        from: e['from'] as string,
        to: e['to'] as string,
        when: str(e['when']),
        loopMax: typeof loopMax === 'string' || typeof loopMax === 'number' ? loopMax : undefined,
      });
    }
  }
  return { entry: str(raw['entry']) ?? nodes[0]?.id ?? '', nodes, edges };
}

function parseEvent(raw: unknown): LoomEventView | null {
  if (
    !isRecord(raw) ||
    typeof raw['seq'] !== 'number' ||
    !Number.isSafeInteger(raw['seq']) ||
    raw['seq'] < 0 ||
    !str(raw['type'])
  ) {
    return null;
  }
  return { ...raw, seq: raw['seq'], at: str(raw['at']) ?? '', type: raw['type'] as string };
}

export function parseLoomState(payload: unknown): LoomState {
  const p = isRecord(payload) ? payload : {};
  const library: LoomLibraryEntry[] = [];
  for (const raw of Array.isArray(p['library']) ? p['library'] : []) {
    if (!isRecord(raw)) continue;
    const kind = str(raw['kind']);
    const tier = str(raw['tier']);
    const ref = str(raw['ref']);
    const id = str(raw['id']);
    if (
      (kind === 'pipeline' || kind === 'profile' || kind === 'prompt') &&
      (tier === 'bundled' || tier === 'user' || tier === 'project') &&
      ref &&
      id
    ) {
      library.push({
        kind,
        tier,
        ref,
        id,
        title: str(raw['title']),
        description: str(raw['description']),
        tags: Array.isArray(raw['tags'])
          ? raw['tags'].filter((t): t is string => typeof t === 'string')
          : undefined,
        trusted: typeof raw['trusted'] === 'boolean' ? raw['trusted'] : undefined,
      });
    }
  }
  const runs = (Array.isArray(p['runs']) ? p['runs'] : [])
    .map(parseRun)
    .filter((r): r is LoomRunSummary => r !== null);
  const approvals: LoomApprovalView[] = [];
  for (const raw of Array.isArray(p['approvals']) ? p['approvals'] : []) {
    if (!isRecord(raw)) continue;
    const runId = str(raw['runId']);
    const approval = parseApproval(raw);
    if (runId && approval)
      approvals.push({ ...approval, runId, pipelineId: str(raw['pipelineId']) ?? '' });
  }
  return {
    available: p['available'] === true,
    unavailableReason: str(p['unavailableReason']),
    library,
    runs,
    approvals,
  };
}

const PROGRESS_KINDS: ReadonlySet<string> = new Set([
  'text',
  'tool',
  'tool_result',
  'result',
  'system',
]);

function parseProgressLine(raw: unknown): LoomProgressLine | null {
  if (!isRecord(raw)) return null;
  const node = str(raw['node']);
  const kind = str(raw['kind']);
  const attempt = raw['attempt'];
  const seq = raw['seq'];
  const order = raw['order'];
  if (!node || !kind || !PROGRESS_KINDS.has(kind)) return null;
  if (typeof attempt !== 'number' || !Number.isInteger(attempt)) return null;
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return null;
  if (typeof order !== 'number' || !Number.isFinite(order)) return null;
  return {
    at: str(raw['at']) ?? '',
    seq,
    order,
    node,
    attempt,
    kind: kind as LoomProgressKind,
    text: str(raw['text']) ?? '',
    name: str(raw['name']),
    ok: typeof raw['ok'] === 'boolean' ? raw['ok'] : undefined,
  };
}

function parseProgress(raw: unknown): LoomProgressLine[] {
  return (Array.isArray(raw) ? raw : [])
    .map(parseProgressLine)
    .filter((line): line is LoomProgressLine => line !== null)
    .slice(-LOOM_SNAPSHOT_MAX_PROGRESS);
}

export function parseLoomRunSnapshot(payload: unknown): LoomRunSnapshot | null {
  if (!isRecord(payload)) return null;
  const run = parseRun(payload['run']);
  if (!run) return null;
  const events = (Array.isArray(payload['events']) ? payload['events'] : [])
    .map(parseEvent)
    .filter((e): e is LoomEventView => e !== null);
  const progress = parseProgress(payload['progress']);
  return {
    run,
    graph: parseGraph(payload['graph']),
    events,
    truncated: payload['truncated'] === true,
    ...(progress.length ? { progress } : {}),
  };
}

export function parseLoomRunEvent(payload: unknown): LoomRunEventFrame | null {
  if (!isRecord(payload)) return null;
  const runId = str(payload['runId']);
  const event = parseEvent(payload['event']);
  return runId && event ? { runId, event } : null;
}

export function parseLoomRunProgress(payload: unknown): LoomRunProgressFrame | null {
  if (!isRecord(payload)) return null;
  const runId = str(payload['runId']);
  const lines = parseProgress(payload['lines']);
  return runId && lines.length ? { runId, lines } : null;
}

export function parseLoomPipeline(payload: unknown): LoomPipelineView | null {
  if (!isRecord(payload) || !str(payload['ref'])) return null;
  const inputs: LoomInputView[] = [];
  for (const raw of Array.isArray(payload['inputs']) ? payload['inputs'] : []) {
    if (isRecord(raw) && str(raw['name']) && str(raw['type'])) {
      inputs.push({
        name: raw['name'] as string,
        type: raw['type'] as string,
        required: raw['required'] === true,
        default: raw['default'],
        description: str(raw['description']),
      });
    }
  }
  return {
    ref: payload['ref'] as string,
    graph: parseGraph(payload['graph']),
    inputs,
    issues: Array.isArray(payload['issues'])
      ? payload['issues'].filter((i): i is string => typeof i === 'string')
      : [],
  };
}

const LOOM_RUN_ACTIONS: ReadonlySet<string> = new Set([
  'start',
  'resume',
  'pause',
  'cancel',
  'retry',
  'approve',
  'skip',
]);

export function parseLoomRunAction(payload: unknown): LoomRunActionResult | null {
  if (!isRecord(payload)) return null;
  const action = str(payload['action']);
  const runId = str(payload['runId']);
  if (!action || !LOOM_RUN_ACTIONS.has(action) || runId === undefined) return null;
  return {
    action: action as LoomRunAction,
    runId,
    ok: payload['ok'] === true,
    message: str(payload['message']) ?? '',
  };
}

const CHAT_STATUSES: ReadonlySet<string> = new Set([...STATUSES, 'starting', 'start-failed']);

function parseApproval(raw: unknown): LoomChatApprovalView | null {
  if (!isRecord(raw)) return null;
  const seq = raw['seq'];
  const node = str(raw['node']);
  const options = Array.isArray(raw['options'])
    ? raw['options'].filter((o): o is string => typeof o === 'string')
    : [];
  if (
    typeof seq !== 'number' ||
    !Number.isSafeInteger(seq) ||
    seq <= 0 ||
    !node ||
    options.length === 0
  )
    return null;
  const expiresAt = str(raw['expiresAt']);
  return {
    seq,
    node,
    message: str(raw['message']) ?? '',
    options,
    ...(expiresAt ? { expiresAt } : {}),
  };
}

/** A non-negative finite number, or undefined. */
function amount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
}

export function parseLoomChatState(payload: unknown): LoomChatState {
  const p = isRecord(payload) ? payload : {};
  const runs: LoomChatRunView[] = [];
  for (const raw of Array.isArray(p['runs']) ? p['runs'] : []) {
    if (!isRecord(raw)) continue;
    const runId = str(raw['runId']);
    const ref = str(raw['ref']);
    const status = str(raw['status']);
    if (!runId || !ref || !status || !CHAT_STATUSES.has(status)) continue;
    const approval = parseApproval(raw['approval']);
    const costUsd = amount(raw['costUsd']);
    const startedBy = raw['startedBy'];
    const workRef = str(raw['workRef']);
    const maxCostUsd = amount(raw['maxCostUsd']);
    const earlierChecks = amount(raw['earlierChecks']);
    const checks = Array.isArray(raw['checks'])
      ? raw['checks'].slice(-20).flatMap((entry): LoomCheckAttempt[] => {
          if (!isRecord(entry)) return [];
          const { step, attempt, outcome, exitCode } = entry;
          if (
            typeof step !== 'string' ||
            !step ||
            step.length > 200 ||
            typeof attempt !== 'number' ||
            !Number.isSafeInteger(attempt) ||
            attempt < 1 ||
            (outcome !== 'passed' && outcome !== 'failed' && outcome !== 'skipped')
          )
            return [];
          return [
            {
              step,
              attempt,
              outcome,
              ...(typeof exitCode === 'number' && Number.isSafeInteger(exitCode)
                ? { exitCode }
                : {}),
            },
          ];
        })
      : undefined;
    const elapsedMs = amount(raw['elapsedMs']);
    const startedAt = str(raw['startedAt']);
    const updatedAt = str(raw['updatedAt']);
    runs.push({
      runId,
      ref,
      status: status as LoomChatRunStatus,
      ...(startedBy === 'agent' || startedBy === 'user' ? { startedBy } : {}),
      ...(startedBy === 'agent' &&
      workRef &&
      workRef.length <= 200 &&
      /^(?:fleet:[\w.-]+|(?:sdd|goal|kanban):[\w.-]+:[\w.-]+)$/.test(workRef)
        ? { workRef }
        : {}),
      ...(maxCostUsd !== undefined ? { maxCostUsd } : {}),
      ...(checks ? { checks } : {}),
      ...(checks && Number.isSafeInteger(earlierChecks) ? { earlierChecks } : {}),
      message: str(raw['message']),
      ...(approval ? { approval } : {}),
      result: str(raw['result']),
      ...(costUsd !== undefined ? { costUsd } : {}),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      ...(startedAt ? { startedAt } : {}),
      ...(updatedAt ? { updatedAt } : {}),
    });
  }
  const token = str(p['token']);
  return {
    sessionId: str(p['sessionId']) ?? '',
    ...(token ? { token } : {}),
    runs,
    ...(p['truncated'] === true ? { truncated: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// The run view both surfaces draw: node states folded from journal lines.

export type LoomNodeState = 'pending' | 'running' | 'ok' | 'failed' | 'waiting' | 'skipped';

export interface LoomNodeView {
  state: LoomNodeState;
  attempt: number;
  output?: unknown;
  error?: { kind: string; message: string } | undefined;
  costUsd?: number | undefined;
  elapsedMs?: number | undefined;
  /** The agent session this attempt ran in (`node.session`), when the node is an agent. */
  sessionId?: string | undefined;
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  iterations?: number | undefined;
  /** Child runs started by a `pipeline`/`map` node, by item index. */
  children?: Record<number, string> | undefined;
}

export interface LoomRunView {
  status: LoomRunStatus;
  nodes: Record<string, LoomNodeView>;
  /** Edge key `from->to` → times taken. */
  edgesTaken: Record<string, number>;
  /** Highest journal seq folded in (later frames with a lower seq are ignored). */
  seq: number;
  costUsd: number;
  waiting?: LoomChatApprovalView | undefined;
  error?: { kind: string; message: string } | undefined;
}

export function emptyLoomRunView(graph: LoomGraph, status: LoomRunStatus = 'running'): LoomRunView {
  const nodes: Record<string, LoomNodeView> = Object.create(null) as Record<string, LoomNodeView>;
  for (const node of graph.nodes) nodes[node.id] = { state: 'pending', attempt: 0 };
  return {
    status,
    nodes,
    edgesTaken: Object.create(null) as Record<string, number>,
    seq: 0,
    costUsd: 0,
  };
}

function nodeOf(view: LoomRunView, id: string): LoomNodeView {
  if (!Object.hasOwn(view.nodes, id)) {
    view.nodes[id] = { state: 'pending', attempt: 0 };
  }
  return view.nodes[id] as LoomNodeView;
}

/** Fold one journal line into the view (pure; returns a new view). */
export function applyLoomEvent(previous: LoomRunView, event: LoomEventView): LoomRunView {
  if (!Number.isSafeInteger(event.seq) || event.seq < 0 || event.seq <= previous.seq) {
    return previous;
  }
  const nodes: Record<string, LoomNodeView> = Object.assign(Object.create(null), previous.nodes);
  const edgesTaken: Record<string, number> = Object.assign(
    Object.create(null),
    previous.edgesTaken,
  );
  const view: LoomRunView = {
    ...previous,
    nodes,
    edgesTaken,
    seq: event.seq,
  };
  const node = typeof event['node'] === 'string' ? event['node'] : undefined;
  if (node) view.nodes[node] = { ...nodeOf(view, node) };
  switch (event.type) {
    case 'node.started':
      if (node) {
        const n = nodeOf(view, node);
        n.state = 'running';
        n.attempt =
          typeof event['attempt'] === 'number' &&
          Number.isSafeInteger(event['attempt']) &&
          event['attempt'] >= 0
            ? event['attempt']
            : n.attempt + 1;
        n.error = undefined;
      }
      break;
    case 'node.session':
      if (node) {
        const sessionId = str(event['sessionId']);
        if (sessionId) nodeOf(view, node).sessionId = sessionId;
      }
      break;
    case 'node.child': {
      if (!node) break;
      const index =
        typeof event['index'] === 'number' &&
        Number.isSafeInteger(event['index']) &&
        event['index'] >= 0
          ? event['index']
          : undefined;
      const childRunId = str(event['childRunId']);
      if (index === undefined || !childRunId) break;
      const n = nodeOf(view, node);
      n.children = { ...(n.children ?? {}), [index]: childRunId };
      break;
    }
    case 'node.finished': {
      if (!node) break;
      const n = nodeOf(view, node);
      const result = isRecord(event['result']) ? event['result'] : {};
      n.state = result['ok'] === true ? 'ok' : 'failed';
      n.output = result['output'];
      const error = isRecord(result['error']) ? result['error'] : undefined;
      n.error = error
        ? { kind: str(error['kind']) ?? 'error', message: str(error['message']) ?? '' }
        : undefined;
      const sessionId = str(result['sessionId']);
      if (sessionId) n.sessionId = sessionId;
      const usage = isRecord(result['usage']) ? result['usage'] : {};
      const finiteNonNeg = (v: unknown): number | undefined =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
      n.costUsd = finiteNonNeg(usage['costUsd']);
      n.elapsedMs = finiteNonNeg(usage['elapsedMs']);
      n.inputTokens = finiteNonNeg(usage['inputTokens']);
      n.outputTokens = finiteNonNeg(usage['outputTokens']);
      n.iterations = finiteNonNeg(usage['iterations']);
      view.costUsd += n.costUsd ?? 0;
      break;
    }
    case 'approval.requested': {
      const request = isRecord(event['request']) ? event['request'] : {};
      const at = str(request['node']);
      if (at) {
        view.nodes[at] = { ...nodeOf(view, at), state: 'waiting' };
        const expiresAt = str(request['expiresAt']);
        view.waiting = {
          seq: event.seq,
          node: at,
          message: str(request['message']) ?? '',
          options: Array.isArray(request['options'])
            ? request['options'].filter((o): o is string => typeof o === 'string')
            : [],
          ...(expiresAt ? { expiresAt } : {}),
        };
      }
      view.status = 'waiting';
      break;
    }
    case 'approval.resolved':
      view.waiting = undefined;
      view.status = 'running';
      if (node) nodeOf(view, node).state = 'running';
      break;
    case 'edge.taken': {
      const key = `${String(event['from'])}->${String(event['to'])}`;
      view.edgesTaken[key] = (view.edgesTaken[key] ?? 0) + 1;
      break;
    }
    case 'run.resumed':
      view.status = 'running';
      break;
    case 'run.retried':
      view.status = 'running';
      view.error = undefined;
      if (node) nodeOf(view, node).state = 'pending';
      break;
    case 'run.skipped': {
      view.status = 'running';
      view.error = undefined;
      if (!node) break;
      const n = nodeOf(view, node);
      const result = isRecord(event['result']) ? event['result'] : {};
      n.state = 'skipped';
      n.output = result['output'];
      n.error = undefined;
      break;
    }
    case 'run.finished': {
      const status = str(event['status']);
      if (status && STATUSES.has(status)) view.status = status as LoomRunStatus;
      const error = isRecord(event['error']) ? event['error'] : undefined;
      view.error = error
        ? { kind: str(error['kind']) ?? 'error', message: str(error['message']) ?? '' }
        : undefined;
      view.waiting = undefined;
      for (const [id, n] of Object.entries(view.nodes)) {
        if (n.state === 'running' || n.state === 'waiting') {
          view.nodes[id] = { ...n, state: view.status === 'success' ? 'ok' : 'failed' };
        }
      }
      break;
    }
    default:
      break;
  }
  return view;
}

/** The view of a whole snapshot. */
export function loomRunViewOf(snapshot: LoomRunSnapshot): LoomRunView {
  let view = emptyLoomRunView(snapshot.graph);
  for (const event of snapshot.events) view = applyLoomEvent(view, event);
  // The run's own status is the authority (a hard-killed driver writes no line).
  return { ...view, status: snapshot.run.status, error: snapshot.run.error ?? view.error };
}
