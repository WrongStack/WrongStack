import {
  type ContentBlock,
  type SessionEvent,
  type SessionSummary,
  totalUsageTokens,
} from '@wrongstack/contracts/types';
import { normalizeSubagentModelPlan } from '@wrongstack/coordination';
import { ToolCallCounter } from '@wrongstack/core/storage';
import { LEADER_EFFORT_META_KEY, readLeaderEffortOverride } from '@wrongstack/core/utils';

/**
 * Stable WebSocket projection for the WebUI history surfaces.
 *
 * Keep this mapping shared by the standalone and CLI-hosted WebUI servers so
 * an initial list, rename refresh, and delete refresh cannot silently expose
 * different session metadata.
 */
export interface SessionHistoryWireEntry {
  id: string;
  title: string;
  name?: string | undefined;
  startedAt: string;
  endedAt?: string | undefined;
  model: string;
  provider: string;
  tokenTotal: number;
  lastActivityAt?: string | undefined;
  messageCount?: number | undefined;
  lastUserMessage?: string | undefined;
  iterationCount?: number | undefined;
  toolCallCount?: number | undefined;
  toolErrorCount?: number | undefined;
  fileChangeCount?: number | undefined;
  toolBreakdown?: Record<string, number> | undefined;
  compactionCount?: number | undefined;
  outcome?: SessionSummary['outcome'];
  branchCount?: number | undefined;
  activeBranchName?: string | undefined;
  isCurrent: boolean;
}

// ── Session Inspection Payload ─────────────────────────────────────────
// Payload returned by session.inspect. The handler loads the JSONL,
// extracts every SessionEvent, and summarises them into a typed shape the
// frontend can render without any domain knowledge of the event union.

/**
 * Extract a preview string from a single content block. The discriminated
 * union of ContentBlock kinds each carry their preview under a different
 * field (`text`, `thinking`, `content`); anything else falls back to a
 * labelled placeholder.
 */
function blockText(block: ContentBlock | string | null | undefined): string {
  if (typeof block === 'string') return block;
  // Journal events are parsed with a shallow type guard, so a content array can
  // hold an entry that is not a block. Render the placeholder instead of
  // throwing out of the whole inspect projection.
  if (!block || typeof block !== 'object') return '[block]';
  switch (block.type) {
    case 'text':
      return block.text;
    case 'thinking':
      return block.thinking;
    case 'tool_use':
      return `[tool:${block.name}]`;
    case 'tool_result':
      return block.content;
    case 'image':
      return '[image]';
    case 'document':
      return `[pdf: ${block.name ?? 'document.pdf'}]`;
    default: {
      const _exhaustive: never = block;
      void _exhaustive;
      return '[block]';
    }
  }
}

/** `value.slice(0, max)` that never keeps half of a surrogate pair. */
function cutText(value: string, max: number): string {
  let end = max;
  if (end > 0) {
    const last = value.charCodeAt(end - 1);
    if (last >= 0xd800 && last <= 0xdbff) end--;
  }
  return value.slice(0, end);
}

function isTextBlock(
  block: ContentBlock | null | undefined,
): block is Extract<ContentBlock, { type: 'text' }> {
  return typeof block === 'object' && block !== null && block.type === 'text';
}

function userContentPreview(content: unknown): string {
  const text = (
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .filter(isTextBlock)
            .map((block) => block.text)
            .join(' ')
        : ''
  )
    .trim()
    .replace(/\s+/g, ' ');
  const normalized = text || '(non-text input)';
  return normalized.length > 160 ? `${cutText(normalized, 159)}…` : normalized;
}

interface SessionInspectEvent {
  ts: string;
  type: SessionEvent['type'];
  label: string;
  detail: string;
}

interface SessionInspectFileEntry {
  operation: string;
  filePath: string;
  toolName: string;
  ts: string;
}

interface SessionInspectPayload {
  id: string;
  title: string;
  name?: string | undefined;
  model: string;
  provider: string;
  startedAt: string;
  endedAt?: string | undefined;
  tokenTotal: number;
  outcome?: SessionSummary['outcome'];
  messageCount: number;
  iterationCount: number;
  toolCallCount: number;
  toolErrorCount: number;
  fileChangeCount: number;
  compactionCount: number;
  toolBreakdown: Record<string, number>;
  events: SessionInspectEvent[];
  fileEvents: SessionInspectFileEntry[];
  lastUserMessage?: string | undefined;
}

function labelForEvent(e: SessionEvent): string {
  switch (e.type) {
    case 'branch_created':
      return `Branch created: ${e.name}`;
    case 'branch_switched':
      return 'Branch switched';
    case 'branch_folded':
      return 'Branch folded';
    case 'branch_status_changed':
      return 'Branch updated';
    case 'session_start':
      return 'Session started';
    case 'subagent_policy':
      return `Subagents ${e.allowed ? 'allowed' : e.companions ? 'blocked (companions allowed)' : 'blocked'}`;
    case 'permission_overrides':
      return 'Session permission rules changed';
    case 'acp_runtime_settings':
      return 'ACP model settings changed';
    case 'acp_companion_link':
      return e.externalSessionId === null ? 'ACP companion unlinked' : 'ACP companion linked';
    case 'subagent_model_plan':
      return 'Subagent model plan updated';
    case 'leader_effort':
      return 'Leader changed its own effort';
    case 'host_notice':
      return e.refused ? 'Agora notification refused' : 'Agora notification';
    case 'session_resumed':
      return 'Session resumed';
    case 'session_forked':
      return `Forked from ${e.parentSessionId}`;
    case 'session_moved':
      return e.fromProject ? `Moved here from ${e.fromProject}` : `Moved to ${e.checkout}`;
    case 'user_input': {
      const content =
        typeof e.content === 'string'
          ? e.content
          : Array.isArray(e.content)
            ? e.content.map(blockText).join('')
            : '[input]';
      return `User: ${content.length > 100 ? cutText(content, 100) + '…' : content}`;
    }
    case 'llm_request':
      return 'LLM request';
    case 'llm_response':
      return 'LLM response';
    case 'enhance_usage':
      return 'Prompt refine';
    case 'tool_use':
      return `Tool: ${e.name}`;
    case 'tool_call_start':
      return `Tool start: ${e.name}`;
    case 'tool_call_end':
      return `Tool done: ${e.name} (${e.durationMs}ms, ${e.ok === false ? 'error' : 'ok'})`;
    case 'tool_result':
      return `Tool result: ${e.id}${e.isError ? ' (error)' : ''}`;
    case 'tool_progress':
      return `Progress: ${e.name} — ${e.event.type}`;
    case 'compaction':
      return `Compaction: ${e.before} → ${e.after} tokens`;
    case 'context_snapshot':
      return 'Context snapshot';
    case 'error':
      return `Error: ${e.message.length > 100 ? cutText(e.message, 100) + '…' : e.message}`;
    case 'session_end':
      return 'Session ended';
    case 'message_appended':
      return `Message appended: ${e.message.role}`;
    case 'message_updated':
      return 'Message updated';
    case 'messages_replaced': {
      const count = e.messagesOmitted ?? e.messages.length;
      return `Messages replaced (${e.messagesOmitted ? '~' : ''}${count} msgs)`;
    }
    case 'messages_dropped':
      return `Oldest ${e.count} message${e.count === 1 ? '' : 's'} evicted`;
    case 'message_truncated':
      return `Message truncated: ${e.before} → ${e.after}`;
    case 'file_event':
      return `File ${e.operation}: ${e.filePath} (${e.toolName})`;
    case 'file_snapshot':
      return `File snapshot at prompt #${e.promptIndex}`;
    case 'file_observation':
      return `File observation: ${e.path}`;
    case 'rewound':
      return `Rewound to prompt #${e.toPromptIndex} (${e.revertedFiles.length} files)`;
    case 'mode_changed':
      return `Mode: ${e.from} → ${e.to}`;
    case 'task_created':
      return `Task created: ${e.title}`;
    case 'task_updated':
      return `Task ${e.taskId}: ${e.status}`;
    case 'task_completed':
      return `Task done: ${e.title}`;
    case 'task_failed':
      return `Task failed: ${e.title} — ${e.error.length > 80 ? cutText(e.error, 80) + '…' : e.error}`;
    case 'agent_spawned':
      return `Agent spawned: ${e.role}`;
    case 'agent_stopped':
      return 'Agent stopped';
    case 'agent_error':
      return `Agent error: ${e.error.length > 80 ? cutText(e.error, 80) + '…' : e.error}`;
    case 'provider_retry':
      return `Retry: ${e.description} (attempt ${e.attempt})`;
    case 'provider_error':
      return `Provider error: ${e.description}`;
    case 'checkpoint':
      return `Checkpoint at prompt #${e.promptIndex}`;
    case 'workspace_checkpoint':
      return `Workspace captured for prompt #${e.promptIndex}`;
    case 'in_flight_start':
      return `In-flight started: ${e.context}`;
    case 'in_flight_end':
      return `In-flight ended: ${e.reason}`;
    case 'side_effect':
      return `Side effect: ${e.toolName} (${e.risk})`;
    case 'delegate_started':
      return `Delegated to ${e.target}`;
    case 'delegate_completed':
      return `Delegation ${e.ok ? 'finished' : 'failed'}: ${e.target}`;
    case 'delegation_delivered':
      return `Delegation result delivered: ${e.delegationId}`;
    case 'loop_detected':
      return `Loop detected (${e.action ?? 'cut'})`;
    case 'model_switched':
      return `Model switched (${e.reason})`;
    case 'skill_activated':
      return `Skill: ${e.skillName}`;
    case 'skill_deactivated':
      return `Skill done: ${e.skillName}`;
    case 'agent_session_linked':
      return `Agent ${e.agentId} → session ${e.agentSessionId}`;
    case 'sandbox_audit':
      return `Sandbox ${e.event} on ${e.tool}`;
    default: {
      // Exhaustiveness check — fires typecheck error if a new event
      // kind is added without a case here. The `never` cast silences
      // the "Property 'type' does not exist on type 'never'" error
      // because TypeScript has already proven this branch is unreachable.
      const _exhaustive: never = e;
      void _exhaustive;
      return String(_exhaustive);
    }
  }
}

function detailForEvent(e: SessionEvent): string {
  switch (e.type) {
    case 'branch_created':
      return `${e.parentBranchId} → ${e.newBranchId} at event #${e.forkSeq}`;
    case 'branch_switched':
      return `${e.fromBranchId} → ${e.toBranchId} · workspace ${e.workspaceRestored ? 'restored' : 'not restored'}`;
    case 'branch_folded':
      return `${e.sourceBranchId} → ${e.targetBranchId}: ${e.summary}${e.archiveSource ? ' · source archived' : ''}`;
    case 'branch_status_changed':
      return [e.targetBranchId, e.name === undefined ? undefined : `name: ${e.name}`, e.status]
        .filter((value) => value !== undefined)
        .join(' · ');
    case 'session_start':
      return `${e.model} @ ${e.provider}`;
    case 'subagent_policy':
      return e.allowed ? 'allowed' : e.companions ? 'companions only' : 'blocked';
    case 'permission_overrides':
      return e.overrides.length === 0
        ? 'none'
        : e.overrides
            .map((o) => `${o.effect} ${o.tool}${o.pattern !== undefined ? ` ${o.pattern}` : ''}`)
            .join('; ');
    case 'host_notice':
      return e.refused
        ? e.refused
        : `${e.unread ?? 0} unread · ${e.turnStarted ? 'turn started' : e.reason}`;
    case 'leader_effort': {
      const rec = readLeaderEffortOverride({ [LEADER_EFFORT_META_KEY]: e.override });
      if (!rec) return 'reset to the user setting';
      return rec.reason ? `${rec.effort} — ${rec.reason}` : rec.effort;
    }
    case 'acp_runtime_settings':
      return 'ACP model / effort';
    case 'acp_companion_link':
      return 'External ACP session';
    case 'subagent_model_plan': {
      const plan = normalizeSubagentModelPlan(e.plan);
      const pinned = plan.slots.filter(
        (slot) => slot.provider || slot.model || slot.tier || slot.fallbackProfile,
      ).length;
      return `${pinned} lane(s) pinned, lock ${plan.lock ? 'on' : 'off'}`;
    }
    case 'session_resumed':
      return `${e.model} @ ${e.provider}`;
    case 'session_forked':
      return `parent checkpoint: ${e.parentCheckpointHash.slice(0, 12)}…`;
    case 'session_moved':
      return `checkout: ${e.checkout}`;
    case 'llm_request':
      return `${e.model} · ${e.messageCount} msgs · ${e.toolCount ?? '?'} tools`;
    case 'llm_response':
      return `${e.stopReason} · ${e.usage.input ?? 0}+${e.usage.output ?? 0} tokens`;
    case 'enhance_usage':
      return `${e.model ?? 'refiner'} · ${e.usage.input ?? 0}+${e.usage.output ?? 0} tokens`;
    case 'tool_use':
      return `id: ${e.id}`;
    case 'tool_call_start':
      return `id: ${e.id}`;
    case 'tool_call_end':
      return `${e.outputBytes ?? e.outputSize ?? 0} B · ${e.outputLines ?? 0} lines`;
    case 'tool_progress':
      return `${e.event.type}${e.event.text ? `: ${e.event.text}` : ''}`;
    case 'compaction':
      return `saved ~${Math.max(0, e.before - e.after)} tokens`;
    case 'context_snapshot':
      return `${e.messages.length} msgs${e.messagesOmitted ? ` (${e.messagesOmitted} omitted)` : ''}`;
    case 'error':
      return `phase: ${e.phase}`;
    case 'session_end':
      return `${e.usage.input ?? 0}+${e.usage.output ?? 0} total tokens`;
    case 'message_appended':
      return `appended ${e.message.role}`;
    case 'message_updated':
      return `at index ${e.index}`;
    case 'messages_replaced':
      return `${e.messagesOmitted ?? e.messages.length} total`;
    case 'messages_dropped':
      return `dropped ${e.count} from the front`;
    case 'message_truncated':
      return `truncated to ${e.after} tokens`;
    case 'mode_changed':
      return `${e.from} → ${e.to}`;
    case 'task_created':
      return `id: ${e.taskId}`;
    case 'task_updated':
      return `${e.taskId}: ${e.status}`;
    case 'task_completed':
      return `${e.taskId}`;
    case 'task_failed':
      return `${e.taskId}: ${e.error}`;
    case 'agent_spawned':
      return `id: ${e.agentId} (${e.role})`;
    case 'agent_stopped':
      return `id: ${e.agentId}`;
    case 'agent_error':
      return `id: ${e.agentId}: ${e.error}`;
    case 'file_event':
      return `${e.filePath} (${e.toolName})`;
    case 'file_snapshot':
      return `${e.files.length} files at prompt #${e.promptIndex}`;
    case 'file_observation':
      return `${e.source === 'user' ? 'user-saved' : 'tool-written'} at ${e.path}`;
    case 'rewound':
      return `${e.revertedFiles.length} files reverted`;
    case 'in_flight_start':
      return e.context;
    case 'in_flight_end':
      return `${e.reason}`;
    case 'side_effect':
      return `${e.toolName} (${e.risk})${e.outcome ? `: ${e.outcome}` : ''}`;
    case 'provider_retry':
      return `delay ${e.delayMs}ms${e.status ? ` · HTTP ${e.status}` : ''}`;
    case 'provider_error':
      return `${e.retryable ? 'retryable' : 'fatal'}${e.status ? ` · HTTP ${e.status}` : ''}`;
    case 'user_input':
      if (typeof e.content === 'string') return `${e.content.length} chars`;
      if (Array.isArray(e.content)) return `${e.content.length} blocks`;
      return 'content unavailable';
    case 'tool_result':
      return `${e.isError ? 'error' : 'ok'}`;
    case 'checkpoint':
      return `prompt #${e.promptIndex}`;
    case 'workspace_checkpoint':
      return `prompt #${e.promptIndex} · ${e.workspaceCheckpoint.entryCount} paths`;
    case 'delegate_started':
      return e.task.length > 80 ? `${cutText(e.task, 79)}…` : e.task;
    case 'delegate_completed':
      return `${e.summary} · ${e.iterations} iterations · ${e.toolCalls} tools`;
    case 'delegation_delivered':
      return e.via ? `via ${e.via}` : e.delegationId;
    case 'loop_detected':
      return `${e.tools || 'message'} ×${e.repeatCount} at iteration ${e.iteration}`;
    case 'model_switched':
      return `${e.from ? `${e.from.providerId}/${e.from.model} → ` : ''}${e.to.providerId}/${e.to.model}`;
    case 'skill_activated':
      return `at ${e.skillName}`;
    case 'skill_deactivated':
      return `at ${e.skillName}`;
    case 'agent_session_linked':
      return e.agentSessionId;
    case 'sandbox_audit':
      return e.event;
    default: {
      // Exhaustiveness check — fires typecheck error if a new SessionEvent
      // kind is added without a label case here.
      const _exhaustive: never = e;
      void _exhaustive;
      return '';
    }
  }
}

export function buildInspectPayload(
  summary: SessionSummary | undefined,
  events: SessionEvent[],
  fallback: {
    id: string;
    title: string;
    model: string;
    provider: string;
    startedAt: string;
    endedAt?: string | undefined;
  },
): SessionInspectPayload {
  const inspectEvents: SessionInspectEvent[] = new Array(events.length);
  const fileEvents: SessionInspectFileEntry[] = [];
  let computedToolCallCount = 0;
  let computedToolErrorCount = 0;
  let computedFileChangeCount = 0;
  let computedCompactionCount = 0;
  let computedMessageCount = 0;
  let computedIterationCount = 0;
  let computedTokenTotal = 0;
  let computedLastUserMessage: string | undefined;
  let computedModel = fallback.model;
  let computedProvider = fallback.provider;
  let lastEventType: SessionEvent['type'] | undefined;
  let hadSessionError = false;
  const computedToolBreakdown: Record<string, number> = Object.create(null);
  const toolCalls = new ToolCallCounter();

  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    lastEventType = e.type;
    if (e.type === 'error' || e.type === 'provider_error') hadSessionError = true;
    inspectEvents[i] = {
      ts: e.ts,
      type: e.type,
      label: labelForEvent(e),
      detail: detailForEvent(e),
    };

    const toolName = toolCalls.observe(e);
    if (toolName !== undefined) {
      computedToolCallCount++;
      computedToolBreakdown[toolName] = (computedToolBreakdown[toolName] ?? 0) + 1;
    }

    if (e.type === 'file_event') {
      fileEvents.push({
        operation: e.operation,
        filePath: e.filePath,
        toolName: e.toolName,
        ts: e.ts,
      });
    } else if (e.type === 'file_snapshot') {
      computedFileChangeCount += e.files.length;
    } else if (e.type === 'tool_result') {
      if (e.isError) computedToolErrorCount++;
    } else if (e.type === 'compaction') {
      computedCompactionCount++;
    } else if (e.type === 'user_input') {
      computedMessageCount++;
      computedLastUserMessage = userContentPreview(e.content);
    } else if (e.type === 'message_appended' && e.version === 1 && e.message) {
      computedMessageCount++;
      if (e.message.role === 'user') {
        computedLastUserMessage = userContentPreview(e.message.content);
      }
    } else if (e.type === 'llm_response') {
      computedMessageCount++;
      computedTokenTotal += totalUsageTokens(e.usage);
      if (e.model) computedModel = e.model;
      if (e.provider) computedProvider = e.provider;
    } else if (e.type === 'in_flight_start') {
      computedIterationCount++;
    } else if (e.type === 'session_end') {
      computedTokenTotal = Math.max(computedTokenTotal, totalUsageTokens(e.usage));
    }
  }

  const s = summary;
  const computedOutcome: SessionSummary['outcome'] =
    lastEventType === 'session_end'
      ? 'completed'
      : lastEventType === 'in_flight_start'
        ? 'aborted'
        : hadSessionError
          ? 'error'
          : undefined;
  return {
    id: s?.id ?? fallback.id,
    title: s?.title ?? fallback.title,
    ...(s?.name !== undefined ? { name: s.name } : {}),
    model: s?.model ?? computedModel,
    provider: s?.provider ?? computedProvider,
    startedAt: s?.startedAt ?? fallback.startedAt,
    ...((s?.endedAt ?? fallback.endedAt) !== undefined
      ? { endedAt: s?.endedAt ?? fallback.endedAt }
      : {}),
    tokenTotal: s?.tokenTotal ?? computedTokenTotal,
    ...((s?.outcome ?? computedOutcome) !== undefined
      ? { outcome: s?.outcome ?? computedOutcome }
      : {}),
    messageCount: s?.messageCount ?? computedMessageCount,
    iterationCount: s?.iterationCount ?? computedIterationCount,
    toolCallCount: s?.toolCallCount ?? computedToolCallCount,
    toolErrorCount: s?.toolErrorCount ?? computedToolErrorCount,
    fileChangeCount: s?.fileChangeCount ?? computedFileChangeCount,
    compactionCount: s?.compactionCount ?? computedCompactionCount,
    toolBreakdown: s?.toolBreakdown ?? computedToolBreakdown,
    events: inspectEvents,
    fileEvents,
    ...((s?.lastUserMessage ?? computedLastUserMessage) !== undefined
      ? { lastUserMessage: s?.lastUserMessage ?? computedLastUserMessage }
      : {}),
  };
}

export function toSessionHistoryEntry(
  summary: SessionSummary,
  currentSessionId: string,
): SessionHistoryWireEntry {
  return {
    id: summary.id,
    title: summary.title,
    ...(summary.name !== undefined ? { name: summary.name } : {}),
    startedAt: summary.startedAt,
    ...(summary.endedAt !== undefined ? { endedAt: summary.endedAt } : {}),
    model: summary.model,
    provider: summary.provider,
    tokenTotal: summary.tokenTotal,
    ...(summary.lastActivityAt !== undefined ? { lastActivityAt: summary.lastActivityAt } : {}),
    ...(summary.messageCount !== undefined ? { messageCount: summary.messageCount } : {}),
    ...(summary.lastUserMessage !== undefined ? { lastUserMessage: summary.lastUserMessage } : {}),
    ...(summary.iterationCount !== undefined ? { iterationCount: summary.iterationCount } : {}),
    ...(summary.toolCallCount !== undefined ? { toolCallCount: summary.toolCallCount } : {}),
    ...(summary.toolErrorCount !== undefined ? { toolErrorCount: summary.toolErrorCount } : {}),
    ...(summary.fileChangeCount !== undefined ? { fileChangeCount: summary.fileChangeCount } : {}),
    ...(summary.toolBreakdown !== undefined ? { toolBreakdown: summary.toolBreakdown } : {}),
    ...(summary.compactionCount !== undefined ? { compactionCount: summary.compactionCount } : {}),
    ...(summary.outcome !== undefined ? { outcome: summary.outcome } : {}),
    ...(summary.branchCount !== undefined ? { branchCount: summary.branchCount } : {}),
    ...(summary.activeBranchName !== undefined
      ? { activeBranchName: summary.activeBranchName }
      : {}),
    isCurrent: summary.id === currentSessionId,
  };
}

export function toSessionHistoryEntries(
  summaries: SessionSummary[],
  currentSessionId: string,
): SessionHistoryWireEntry[] {
  return summaries.map((summary) => toSessionHistoryEntry(summary, currentSessionId));
}
