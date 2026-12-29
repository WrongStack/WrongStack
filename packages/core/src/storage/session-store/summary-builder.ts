import { effectiveInputTokens } from '@wrongstack/contracts/types/provider';
import type { SecretScrubber } from '@wrongstack/contracts/types/secret-scrubber';
import type { SessionEvent, SessionSummary } from '@wrongstack/contracts/types/session';
import { sessionContentPreview, userInputTitle } from '../session-helpers.js';
import { isSessionErrorEvent, resolveSessionOutcome } from '../session-outcome.js';
import { scrubPersistedSessionEvent } from '../session-read-scrubber.js';
import { ToolCallCounter } from '../tool-call-counter.js';
import { isOwnerEvent } from './replay.js';
import { createTranscriptLineReader, stripTranscriptBom } from './transcript-io.js';

export async function summarizeSessionFile(opts: {
  id: string;
  file: string;
  mtime: string;
  secretScrubber: SecretScrubber;
}): Promise<SessionSummary> {
  return summarizeSessionEventSequence({
    id: opts.id,
    events: iterateSessionEvents(opts.file, opts.secretScrubber),
    mtime: opts.mtime,
  });
}

export async function summarizeSessionEvents(opts: {
  id: string;
  events: Iterable<SessionEvent>;
  mtime: string;
}): Promise<SessionSummary> {
  return summarizeSessionEventSequence(opts);
}

async function summarizeSessionEventSequence(opts: {
  id: string;
  events: Iterable<SessionEvent> | AsyncIterable<SessionEvent>;
  mtime: string;
}): Promise<SessionSummary> {
  const { id, events, mtime } = opts;
  try {
    let title = '(empty session)';
    let startedAt = new Date(0).toISOString();
    let endedAt: string | undefined;
    let model = 'unknown';
    let provider = 'unknown';
    let tokenIn = 0;
    let tokenOut = 0;
    let iterationCount = 0;
    let toolCallCount = 0;
    const toolCalls = new ToolCallCounter();
    let toolErrorCount = 0;
    let fileChangeCount = 0;
    let compactionCount = 0;
    let messageCount = 0;
    let lastUserMessage: string | undefined;
    let lastUserMessageMs = Number.NEGATIVE_INFINITY;
    // Seed lastActivityAt from mtime when startedAt is still the epoch
    // default (empty session or no session_start event), so the summary
    // shows the file's real last-modified time instead of 1970-01-01.
    let lastActivityAt = startedAt;
    let lastActivityMs = Date.parse(startedAt);
    if (lastActivityMs === 0 || !Number.isFinite(lastActivityMs)) {
      const mtimeMs = Date.parse(mtime);
      if (Number.isFinite(mtimeMs) && mtimeMs > 0) {
        lastActivityAt = mtime;
        lastActivityMs = mtimeMs;
      }
    }
    const toolBreakdown: Record<string, number> = {};

    let lastEventType: SessionEvent['type'] | undefined;
    let hasError = false;
    let sawStart = false;
    let forkedFrom: string | undefined;
    let checkout: string | undefined;
    const branchNames = new Map<string, string>([['main', 'main']]);
    let activeBranchId = 'main';

    for await (const e of events) {
      const calledTool = toolCalls.observe(e);
      if (calledTool !== undefined) {
        toolCallCount++;
        const prev = Object.hasOwn(toolBreakdown, calledTool)
          ? (toolBreakdown[calledTool] ?? 0)
          : 0;
        toolBreakdown[calledTool] = prev + 1;
      }
      // Include worker costs and operational counts, but only replay the
      // owner's conversation, route and lifecycle into the picker.
      if ((e.type === 'llm_response' || e.type === 'enhance_usage') && e.usage) {
        const usage = e.usage;
        tokenIn += effectiveInputTokens(usage.input == null ? { ...usage, input: 0 } : usage);
        tokenOut += usage.output ?? 0;
      }
      if (e.type === 'compaction') compactionCount++;
      else if (e.type === 'in_flight_start') iterationCount++;
      else if (e.type === 'tool_result' && e.isError) toolErrorCount++;
      else if (e.type === 'file_snapshot' && Array.isArray(e.files))
        fileChangeCount += e.files.length;
      if (!isOwnerEvent(e)) continue;
      lastEventType = e.type;
      const eventActivityMs = Date.parse(e.ts);
      if (
        Number.isFinite(eventActivityMs) &&
        (!Number.isFinite(lastActivityMs) || eventActivityMs > lastActivityMs)
      ) {
        lastActivityAt = e.ts;
        lastActivityMs = eventActivityMs;
      }
      if (
        (e.type === 'session_start' ||
          e.type === 'session_resumed' ||
          e.type === 'session_moved') &&
        e.checkout
      ) {
        checkout = e.checkout;
      }
      if (e.type === 'session_start') {
        if (!sawStart) {
          sawStart = true;
          startedAt = e.ts;
          model = e.model ?? 'unknown';
          provider = e.provider ?? 'unknown';
        }
      } else if (e.type === 'session_resumed') {
        endedAt = undefined;
        if (!sawStart) {
          sawStart = true;
          startedAt = e.ts;
        }
        if (e.model) model = e.model;
        if (e.provider) provider = e.provider;
      } else if (e.type === 'session_end') {
        endedAt = e.ts;
      } else if (e.type === 'user_input') {
        if (title === '(empty session)') title = userInputTitle(e.content);
        const userMessageMs = Date.parse(e.ts);
        if (!Number.isFinite(userMessageMs) || userMessageMs >= lastUserMessageMs) {
          lastUserMessage = sessionContentPreview(e.content);
          if (Number.isFinite(userMessageMs)) lastUserMessageMs = userMessageMs;
        }
        messageCount++;
      } else if (e.type === 'message_appended' && e.version === 1 && e.message) {
        // NOT a message count: the writer journals each message twice — once as
        // `user_input`/`llm_response`, then again as this exact-state projection
        // (load-session-data.ts: "The writer records a prompt as `user_input`
        // and then journals the same message"). Counting both double-counted
        // every modern journal and made this summary disagree with the live
        // tracker, which counts only the first form. The title / last-user-
        // message derivation below stays: it is idempotent beside the
        // `user_input` branch above.
        if (e.message.role === 'user') {
          if (title === '(empty session)') title = userInputTitle(e.message.content);
          const userMessageMs = Date.parse(e.ts);
          if (!Number.isFinite(userMessageMs) || userMessageMs >= lastUserMessageMs) {
            lastUserMessage = sessionContentPreview(e.message.content);
            if (Number.isFinite(userMessageMs)) lastUserMessageMs = userMessageMs;
          }
        }
      } else if (e.type === 'llm_response') {
        messageCount++;
        // A mid-session model switch or fallback rotation is only visible on
        // the response that used it; session_start/session_resumed record the
        // model the session OPENED with. Last writer wins, matching the live
        // tracker so a rebuilt summary equals the one the writer produced.
        if (e.model) model = e.model;
        if (e.provider) provider = e.provider;
      } else if (e.type === 'session_forked') forkedFrom = e.parentSessionId;
      else if (e.type === 'branch_created') branchNames.set(e.newBranchId, e.name);
      else if (e.type === 'branch_switched') activeBranchId = e.toBranchId;
      else if (e.type === 'branch_status_changed' && e.name) {
        branchNames.set(e.targetBranchId, e.name);
      } else if (isSessionErrorEvent(e)) hasError = true;
    }

    const outcome = resolveSessionOutcome(lastEventType, hasError);
    const activeBranchName = branchNames.get(activeBranchId) ?? 'main';

    return {
      id,
      title,
      startedAt,
      endedAt,
      model,
      provider,
      tokenTotal: tokenIn + tokenOut,
      ...(forkedFrom !== undefined ? { forkedFrom } : {}),
      ...(checkout !== undefined ? { checkout } : {}),
      lastActivityAt,
      messageCount,
      ...(lastUserMessage !== undefined ? { lastUserMessage } : {}),
      iterationCount: iterationCount > 0 ? iterationCount : undefined,
      toolCallCount: toolCallCount > 0 ? toolCallCount : undefined,
      toolErrorCount: toolErrorCount > 0 ? toolErrorCount : undefined,
      fileChangeCount: fileChangeCount > 0 ? fileChangeCount : undefined,
      // Same shape the live tracker returns (compactionCount > 0 ? … : undefined).
      compactionCount: compactionCount > 0 ? compactionCount : undefined,
      ...(branchNames.size > 1 ? { branchCount: branchNames.size } : {}),
      ...(branchNames.size > 1 && activeBranchName !== 'main' ? { activeBranchName } : {}),
      toolBreakdown: Object.keys(toolBreakdown).length > 0 ? toolBreakdown : {},
      outcome,
    };
  } catch {
    return {
      id,
      title: '(damaged)',
      startedAt: mtime,
      model: 'unknown',
      provider: 'unknown',
      tokenTotal: 0,
      lastActivityAt: mtime,
      messageCount: 0,
    };
  }
}

export async function* iterateSessionEvents(
  file: string,
  secretScrubber: SecretScrubber,
): AsyncGenerator<SessionEvent> {
  const reader = createTranscriptLineReader(file);
  try {
    for await (const line of reader.lines) {
      if (!line.trim()) continue;
      try {
        const parsed: unknown = JSON.parse(stripTranscriptBom(line));
        if (
          parsed !== null &&
          typeof parsed === 'object' &&
          typeof (parsed as { type?: unknown | undefined }).type === 'string' &&
          typeof (parsed as { ts?: unknown | undefined }).ts === 'string'
        ) {
          yield scrubPersistedSessionEvent(parsed as SessionEvent, secretScrubber);
        }
      } catch {
        // skip malformed JSON
      }
    }
  } finally {
    reader.close();
  }
}
