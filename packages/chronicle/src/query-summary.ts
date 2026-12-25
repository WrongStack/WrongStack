import { compareEvents, readPath } from './query-matching.js';
import type { ChronicleSignalFamily, ChronicleSummary } from './query-types.js';
import type { ChronicleEvent } from './types.js';

export interface SummaryAcc {
  logicalRequestIds: Set<string>;
  modelAttempts: number;
  completedAttempts: number;
  failedAttempts: number;
  scheduledRetries: number;
  fallbacks: number;
  providers: Set<string>;
  models: Set<string>;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costByScope: Map<string, { cost: number; event: ChronicleEvent }>;
  providerDurations: number[];
  toolCalls: number;
  completedTools: number;
  failedTools: number;
  toolDurations: number[];
  processes: number;
  failedProcesses: number;
  fileEvents: number;
  uniqueFiles: Set<string>;
  agentEvents: number;
  uniqueAgents: Set<string>;
  decisions: number;
  escalations: number;
  failures: number;
  cancellations: number;
  families: Record<ChronicleSignalFamily, number>;
  failuresByFamily: Record<ChronicleSignalFamily, number>;
}

/**
 * Exported for the SQLite query engine (`sqlite-query.ts`).
 *
 * Filtering and summarisation are the parts of `ChronicleQuery` with real
 * semantics — family classification, nested `usage.*` attribute paths, cost
 * de-duplication by scope, a p95 over every matching duration. Re-expressing
 * those in SQL would create a second definition that drifts from this one, and
 * the drift would show up as quietly different numbers rather than an error.
 * The SQLite engine therefore uses SQL only to narrow candidates, then runs
 * these exact functions over the parsed events.
 */
export function createSummaryAccumulator(): SummaryAcc {
  return {
    logicalRequestIds: new Set(),
    modelAttempts: 0,
    completedAttempts: 0,
    failedAttempts: 0,
    scheduledRetries: 0,
    fallbacks: 0,
    providers: new Set(),
    models: new Set(),
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costByScope: new Map(),
    providerDurations: [],
    toolCalls: 0,
    completedTools: 0,
    failedTools: 0,
    toolDurations: [],
    processes: 0,
    failedProcesses: 0,
    fileEvents: 0,
    uniqueFiles: new Set(),
    agentEvents: 0,
    uniqueAgents: new Set(),
    decisions: 0,
    escalations: 0,
    failures: 0,
    cancellations: 0,
    families: {
      llm: 0,
      agent: 0,
      tool: 0,
      file: 0,
      memory: 0,
      task: 0,
      decision: 0,
      runtime: 0,
      finding: 0,
    },
    failuresByFamily: {
      llm: 0,
      agent: 0,
      tool: 0,
      file: 0,
      memory: 0,
      task: 0,
      decision: 0,
      runtime: 0,
      finding: 0,
    },
  };
}

export function updateSummary(acc: SummaryAcc, event: ChronicleEvent): void {
  // Families
  const family = signalFamily(event);
  acc.families[family]++;
  if (isTerminalFailure(event)) acc.failuresByFamily[family]++;

  // Running counts per event type
  if (event.correlation.logicalRequestId)
    acc.logicalRequestIds.add(event.correlation.logicalRequestId);
  if (event.runtime?.providerId) acc.providers.add(event.runtime.providerId);
  if (event.runtime?.modelId) acc.models.add(event.runtime.modelId);

  const type = activityType(event);
  if (type === 'provider.attempt.started') acc.modelAttempts++;
  else if (type === 'provider.attempt.completed') {
    acc.completedAttempts++;
    acc.inputTokens += numberAt(event, 'usage.input');
    acc.outputTokens += numberAt(event, 'usage.output');
    acc.cacheReadTokens += numberAt(event, 'usage.cacheRead');
    acc.cacheWriteTokens += numberAt(event, 'usage.cacheWrite');
    const dur = durationMs(event);
    if (dur > 0) acc.providerDurations.push(dur);
  } else if (type === 'provider.attempt.failed') {
    acc.failedAttempts++;
    if (event.attributes?.retryScheduled === true) acc.scheduledRetries++;
    const dur = durationMs(event);
    if (dur > 0) acc.providerDurations.push(dur);
  } else if (type === 'provider.fallback') acc.fallbacks++;
  else if (type === 'tool.started') acc.toolCalls++;
  else if (type === 'tool.executed') {
    acc.completedTools++;
    if (isFailedSubagentTool(event)) acc.failedTools++;
    const dur = durationMs(event);
    if (dur > 0) acc.toolDurations.push(dur);
  } else if (type === 'tool.failed') {
    acc.failedTools++;
    const dur = durationMs(event);
    if (dur > 0) acc.toolDurations.push(dur);
  } else if (type === 'process.started') acc.processes++;
  else if (type === 'process.completed' && event.outcome === 'failure') acc.failedProcesses++;
  else if (type === 'decision.requested') acc.decisions++;
  else if (type === 'decision.escalated') acc.escalations++;

  // Token accounted — keep the latest finite snapshot per scope. Zero is a
  // meaningful reset, and compareEvents makes ties independent of scan order.
  // `subagent.token_accounted` is the bridged name a subagent's spend arrives
  // under (its own EventBus never reaches Chronicle); scopeKey includes the
  // agent, so leader and subagent snapshots occupy separate slots and the
  // cost sum covers both instead of silently dropping every subagent.
  const tokenAttributes = tokenSnapshotAttributes(event);
  if (tokenAttributes) {
    const cost = readPath(tokenAttributes, 'cost.total');
    if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
      const key = scopeKey(event);
      const existing = acc.costByScope.get(key);
      if (!existing || compareEvents(event, existing.event) > 0) {
        acc.costByScope.set(key, { cost, event });
      }
    }
  }

  // File evidence
  if (event.resource?.kind === 'file' || event.eventType.startsWith('file.')) {
    acc.fileEvents++;
    if (event.resource?.path) acc.uniqueFiles.add(event.resource.path);
  }

  // Agent events
  if (family === 'agent') acc.agentEvents++;
  if (event.scope.agentId) acc.uniqueAgents.add(event.scope.agentId);

  // Terminal failures and cancellations
  if (isTerminalFailure(event)) acc.failures++;
  if (event.outcome === 'cancelled' || event.outcome === 'abandoned') acc.cancellations++;
}

export function finalizeSummary(acc: SummaryAcc): ChronicleSummary {
  const sortedProviderDurations = acc.providerDurations.slice().sort((a, b) => a - b);
  const sortedToolDurations = acc.toolDurations.slice().sort((a, b) => a - b);
  const totalCost = [...acc.costByScope.values()].reduce((sum, entry) => sum + entry.cost, 0);
  return {
    logicalRequests: acc.logicalRequestIds.size,
    modelAttempts: acc.modelAttempts,
    completedAttempts: acc.completedAttempts,
    failedAttempts: acc.failedAttempts,
    scheduledRetries: acc.scheduledRetries,
    fallbacks: acc.fallbacks,
    providers: acc.providers.size,
    models: acc.models.size,
    inputTokens: acc.inputTokens,
    outputTokens: acc.outputTokens,
    cacheReadTokens: acc.cacheReadTokens,
    cacheWriteTokens: acc.cacheWriteTokens,
    estimatedCostUsd: totalCost,
    providerAvgDurationMs: average(sortedProviderDurations),
    providerP95DurationMs: percentile(sortedProviderDurations, 0.95),
    toolCalls: acc.toolCalls,
    completedTools: acc.completedTools,
    failedTools: acc.failedTools,
    toolAvgDurationMs: average(sortedToolDurations),
    processes: acc.processes,
    failedProcesses: acc.failedProcesses,
    fileEvents: acc.fileEvents,
    uniqueFiles: acc.uniqueFiles.size,
    agentEvents: acc.agentEvents,
    uniqueAgents: acc.uniqueAgents.size,
    decisions: acc.decisions,
    escalations: acc.escalations,
    failures: acc.failures,
    cancellations: acc.cancellations,
    families: acc.families,
    failuresByFamily: acc.failuresByFamily,
  };
}

const TOKEN_EVENT_TYPES: ReadonlySet<string> = new Set([
  'token.accounted',
  'subagent.token_accounted',
]);

/**
 * The cumulative token snapshot an event carries, shaped like a raw
 * `token.accounted` payload (`usage.*`, `cost.total`), or undefined when the
 * event carries none.
 *
 * At the default `balanced` detail level the counter sink folds every
 * `token.accounted` / `subagent.token_accounted` into a `metrics.counter`
 * aggregate and keeps the cumulative fields under `latest` (counter-sink.ts
 * LATEST_ATTRIBUTES). Readers that only recognized the raw names saw no cost
 * at all for a default-configured project. Shared with the metrics ingest so
 * both cost views read the aggregate the same way.
 */
export function tokenSnapshotAttributes(
  event: ChronicleEvent,
): Record<string, unknown> | undefined {
  if (TOKEN_EVENT_TYPES.has(event.eventType)) return event.attributes ?? {};
  if (event.eventType !== 'metrics.counter') return undefined;
  const counter = event.attributes?.counter;
  if (typeof counter !== 'string' || !TOKEN_EVENT_TYPES.has(counter)) return undefined;
  const latest = event.attributes?.latest;
  const value = (key: string): unknown =>
    latest && typeof latest === 'object' ? (latest as Record<string, unknown>)[key] : undefined;
  return {
    usage: {
      input: value('usage.input'),
      output: value('usage.output'),
      cacheRead: value('usage.cacheRead'),
      cacheWrite: value('usage.cacheWrite'),
    },
    cost: { total: value('cost.total') },
  };
}

function numberAt(event: ChronicleEvent, dotPath: string): number {
  const value = readPath(event.attributes ?? {}, dotPath);
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function durationMs(event: ChronicleEvent): number {
  // A bridged subagent attempt has its duration among the attributes only.
  if (event.durationNs === undefined) return numberAt(event, 'durationMs');
  const value = Number(event.durationNs) / 1_000_000;
  return Number.isFinite(value) ? value : 0;
}

function average(values: number[]): number {
  return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : 0;
}

function percentile(sorted: number[], quantile: number): number {
  return sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * quantile) - 1))]!
    : 0;
}

function scopeKey(event: ChronicleEvent): string {
  return `${event.scope.projectId ?? ''}\0${event.scope.sessionId ?? ''}\0${event.scope.agentId ?? ''}`;
}

/** Shared with ChronicleMetricsStore so its default-view summary classifies
 *  events identically to the raw-scan summary it stands in for. */
export function signalFamily(event: ChronicleEvent): ChronicleSignalFamily {
  if (/^(?:decision|brain|permission)\./.test(event.eventType)) return 'decision';
  if (
    event.resource?.kind === 'file' ||
    event.resource?.kind === 'symbol' ||
    /^(?:file|worktree)\./.test(event.eventType)
  )
    return 'file';
  if (/^(?:provider|token|context|ctx|compaction)\./.test(event.eventType)) return 'llm';
  if (/^(?:agent|subagent|delegate|fleet|concurrency)\./.test(event.eventType)) return 'agent';
  if (/^(?:tool|process|mcp|network)\./.test(event.eventType)) return 'tool';
  if (/^(?:memory|storage|trust)\./.test(event.eventType)) return 'memory';
  if (/^(?:sdd|task|kanban|checkpoint|session|iteration|in_flight)\./.test(event.eventType))
    return 'task';
  if (/^(?:finding|review)\./.test(event.eventType)) return 'finding';
  return 'runtime';
}

/**
 * The event name with a subagent's model and tool activity under the leader's
 * names. A subagent's own event bus never reaches Chronicle, only the bridged
 * `subagent.` events do; totals that knew the leader's names alone left out
 * most model calls of a project that works with agents. Shared with the
 * metrics ingest so both views count the same.
 */
export function activityType(event: ChronicleEvent): string {
  switch (event.eventType) {
    case 'subagent.provider_attempt':
      return `provider.attempt.${String(event.attributes?.outcome)}`;
    case 'subagent.tool_started':
      return 'tool.started';
    case 'subagent.tool_executed':
      return 'tool.executed';
    default:
      return event.eventType;
  }
}

/** The leader reports a failed tool in a `tool.failed` of its own; a subagent does not. */
export function isFailedSubagentTool(event: ChronicleEvent): boolean {
  return event.eventType === 'subagent.tool_executed' && event.outcome === 'failure';
}

/** Shared with ChronicleMetricsStore — see signalFamily(). */
export function isTerminalFailure(event: ChronicleEvent): boolean {
  if (activityType(event) === 'provider.attempt.failed')
    return event.attributes?.retryScheduled !== true;
  return (
    isFailedSubagentTool(event) ||
    event.eventType === 'tool.failed' ||
    (event.eventType === 'process.completed' && event.outcome === 'failure') ||
    /^(?:agent\.run\.error|sdd\.task\.failed|compaction\.failed|network\.request\.failed)$/.test(
      event.eventType,
    )
  );
}
