import type { ContentBlock } from '@wrongstack/contracts/types';
import { tuiStreamFlushMs } from '@wrongstack/core/utils';
import { DEFAULT_MIN_IMPORTANCE, DEFAULT_MIN_SCORE, MIN_RELATION_STRENGTH } from '@wrongstack/sage';
import { isFinalTurnStopReason } from '@wrongstack/tools/next-steps';
import { type Dispatch, type MutableRefObject, type SetStateAction, useEffect } from 'react';
import type { Action } from '../app-action-type.js';
import type { AppProps } from '../app-props.js';
import { networkAccessHint } from '../browser-access-hint.js';
import { fmtRatioPct } from '../components/status-bar-format.js';
import {
  applyMemoryContextSnapshot,
  applyMemoryInjectorRun,
  emptyMemoryContextMonitor,
  type MemoryContextMonitorState,
  memoryEventMatchesSession,
} from '../memory-context-monitor.js';
import { memoryLifecycleEntry } from '../memory-lifecycle-entry.js';
import {
  MAX_ASSISTANT_STREAM_RETAINED_CHARS,
  MAX_TOOL_STREAM_RETAINED_CHARS,
  retainStreamTail,
} from '../reducers/helpers.js';
import { contentBlocksText } from '../rehydrate-history.js';
import {
  recordProviderResponse,
  recordProviderTextDelta,
  recordProviderThinkingDelta,
  recordStreamFlush,
  recordToolExecuted,
  recordToolProgress,
} from '../tui-memory-counters.js';
import { subscribeProviderRoutingEvents } from './provider-routing-events.js';
import { formatDelegateStartedText, formatDelegateSuccessText } from './subagent-history-format.js';

function canonicalStreamSegments(content: readonly ContentBlock[]): Array<{
  kind: 'assistant' | 'thinking';
  text: string;
}> {
  const segments: Array<{ kind: 'assistant' | 'thinking'; text: string }> = [];
  for (const block of content) {
    const kind =
      block.type === 'text' ? 'assistant' : block.type === 'thinking' ? 'thinking' : null;
    const text =
      block.type === 'text' ? block.text : block.type === 'thinking' ? block.thinking : '';
    if (!kind || !text.trim()) continue;
    const previous = segments.at(-1);
    if (previous?.kind === kind) previous.text += text;
    else segments.push({ kind, text });
  }
  return segments;
}

/**
 * The one line of injector arithmetic worth carrying inline: what the block
 * cost, plus the context pressure when it was high enough to have shrunk the
 * budget (below that it is a constant nobody reads). Everything else — per
 * memory scores, gates, the searched query, reject buckets — lives in the
 * context panel, which keeps every run rather than only the injecting ones.
 */
function formatSageInjectionStats(run: { injectedChars: number; contextPressure: number }): string {
  const parts = [`+${run.injectedChars} chars`];
  if (run.contextPressure >= 0.65) {
    parts.push(`ctx ${fmtRatioPct(run.contextPressure)}`);
  }
  return parts.join(' · ');
}

interface ProviderEventBridgeOptions {
  events: AppProps['events'];
  agent: AppProps['agent'];
  dispatch: Dispatch<Action>;
  streamingTextRef: MutableRefObject<string>;
  streamSegmentsRef: MutableRefObject<Array<{ kind: 'assistant' | 'thinking'; text: string }>>;
  pendingDeltaRef: MutableRefObject<string>;
  flushTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  sessionGenerationRef: MutableRefObject<number>;
  activeRunGenerationRef: MutableRefObject<number>;
  assistantCommittedThisRunRef: MutableRefObject<boolean>;
  setMemoryContextMonitor: Dispatch<SetStateAction<MemoryContextMonitorState>>;
}

/**
 * `tool.executed.output` is deliberately a transport preview. The canonical
 * tool result is appended to the conversation after the event is emitted and
 * after the session-event batch has been persisted. Resolve it from the agent
 * state rather than copying the event preview. Keeping this lookup here
 * preserves the compact event wire contract for every other subscriber.
 */
function fullToolResultFromState(
  agent: AppProps['agent'],
  toolUseId: string | undefined,
): string | undefined {
  if (!toolUseId) return undefined;
  const messages = agent.ctx.state?.messages;
  if (!Array.isArray(messages)) return undefined;
  for (let i = messages.length - 1; i >= 0; i--) {
    const content = messages[i]?.content;
    if (!Array.isArray(content)) continue;
    for (let j = content.length - 1; j >= 0; j--) {
      const block = content[j];
      if (block?.type === 'tool_result' && block.tool_use_id === toolUseId) {
        return block.content;
      }
    }
  }
  return undefined;
}

/** Bridges provider/tool/delegate/memory events into render-neutral TUI actions. */
export function useProviderEventBridge({
  events,
  agent,
  dispatch,
  streamingTextRef,
  streamSegmentsRef,
  pendingDeltaRef,
  flushTimerRef,
  sessionGenerationRef,
  activeRunGenerationRef,
  assistantCommittedThisRunRef,
  setMemoryContextMonitor,
}: ProviderEventBridgeOptions): void {
  // Subscribe to provider streaming events.
  useEffect(() => {
    // Throttle stream delta DISPATCHES — refs accumulate every token; React
    // state flushes on FLUSH_MS (balanced ~10fps, frugal ~6–7fps via profile).
    // Canonical output stays in provider.response / session log.
    const FLUSH_MS = tuiStreamFlushMs();
    let pendingToolStream: {
      toolUseId: string;
      name: string;
      text: string;
      startedAt: number;
    } | null = null;
    // Injector stats waiting for the tool entry they belong to. The injector
    // runs inside the tool-call pipeline, so `memory.injector_run` always
    // lands before the `tool.executed` that carries the injected block —
    // stash the numbers here and render them on the memory panel itself
    // instead of as a second, separate card saying the same thing.
    const pendingSageStats = new Map<string, string>();
    const pendingToolEntries = new Map<string, { add: (output: string | undefined) => void }>();
    const flushCanonicalToolResults = (): void => {
      for (const [toolUseId, pending] of pendingToolEntries) {
        const output = fullToolResultFromState(agent, toolUseId);
        if (output === undefined) continue;
        pending.add(output);
        pendingToolEntries.delete(toolUseId);
      }
    };
    const state = agent.ctx.state;
    const offStateChange =
      typeof state?.onChange === 'function'
        ? state.onChange((change) => {
            if (
              change.kind === 'message_appended' ||
              change.kind === 'message_updated' ||
              change.kind === 'messages_replaced'
            ) {
              flushCanonicalToolResults();
            }
          })
        : undefined;
    const appendStreamSegment = (kind: 'assistant' | 'thinking', text: string) => {
      const last = streamSegmentsRef.current.at(-1);
      if (last?.kind === kind) {
        last.text = retainStreamTail(last.text, text, MAX_ASSISTANT_STREAM_RETAINED_CHARS);
      } else {
        streamSegmentsRef.current.push({
          kind,
          text: retainStreamTail('', text, MAX_ASSISTANT_STREAM_RETAINED_CHARS),
        });
      }
      if (streamSegmentsRef.current.length > 8) {
        streamSegmentsRef.current.splice(0, streamSegmentsRef.current.length - 8);
      }
    };
    const flush = () => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) {
        pendingToolStream = null;
        pendingDeltaRef.current = '';
        flushTimerRef.current = null;
        return;
      }
      if (pendingToolStream) {
        dispatch({ type: 'toolStreamAppend', ...pendingToolStream });
        pendingToolStream = null;
      }
      if (pendingDeltaRef.current) {
        dispatch({ type: 'streamDelta', delta: pendingDeltaRef.current });
        pendingDeltaRef.current = '';
      }
      recordStreamFlush();
      flushTimerRef.current = null;
    };
    const scheduleFlush = () => {
      if (!flushTimerRef.current) flushTimerRef.current = setTimeout(flush, FLUSH_MS);
    };
    const offDelta = events.on('provider.text_delta', (e) => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) return;
      // Strip any bracketed-paste DCS sequences that some providers echo
      // into the stream. They are invisible in a real terminal but appear as
      // junk text if Ink's raw rendering catches them. The ESC byte is
      // matched optionally — a stripped/split ESC would otherwise leave a
      // bare `[200~` in the rendered text (same failure as the input path).
      const text = e.text.replace(/\x1b?\[200~|\x1b?\[201~/g, '');
      recordProviderTextDelta(text.length);
      streamingTextRef.current = retainStreamTail(
        streamingTextRef.current,
        text,
        MAX_ASSISTANT_STREAM_RETAINED_CHARS,
      );
      appendStreamSegment('assistant', text);
      pendingDeltaRef.current += text;
      scheduleFlush();
    });
    const offThinking = events.on('provider.thinking_delta', (e) => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) return;
      // Reasoning/thinking deltas (Codex reasoning summaries, Anthropic
      // extended thinking, OpenAI-compatible <think> blocks). Buffered in
      // stream-order alongside assistant prose so the per-iteration flush
      // commits them as a THINKING entry BEFORE the next tool entry, and
      // the live tail mirrors whatever segment type is currently streaming.
      const text = e.text.replace(/\x1b?\[200~|\x1b?\[201~/g, '');
      recordProviderThinkingDelta(text.length);
      appendStreamSegment('thinking', text);
      pendingDeltaRef.current += text;
      scheduleFlush();
    });
    const offOutputProgress = events.on('provider.output_progress', (e) => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) return;
      dispatch({
        type: 'streamActivityFrame',
        frame: { type: 'provider.output_progress', payload: e },
      });
    });
    const offToolStart = events.on('tool.started', (e) => {
      dispatch({ type: 'streamActivityFrame', frame: { type: 'tool.started' } });
      dispatch({ type: 'toolStarted', id: e.id, name: e.name });
      dispatch({ type: 'leaderToolStart', name: e.name });
    });
    const offIterStart = events.on('iteration.started', () => {
      dispatch({ type: 'streamActivityFrame', frame: { type: 'iteration.started' } });
      dispatch({ type: 'leaderIterStart' });
    });
    const offIterEnd = events.on('iteration.completed', () => {
      dispatch({ type: 'leaderIterEnd' });
    });
    const offToolProgress = events.on('tool.progress', (e) => {
      // Only `partial_output` becomes the live tail. Other event kinds
      // (`log`, `warning`, `metric`, `file_changed`) are deliberately not
      // rendered here — they pile up too fast and would steal screen real
      // estate from the assistant text. They still flow through EventBus
      // for observability/metrics consumers.
      if (e.event.type !== 'partial_output' || !e.event.text) return;
      recordToolProgress(e.event.text.length);
      // Coalesce tool stream paints with the same flush window as assistant
      // text — every partial_output used to force a full history re-render.
      const prev = pendingToolStream;
      if (prev && prev.toolUseId === e.id) {
        pendingToolStream = {
          ...prev,
          text: retainStreamTail(prev.text, e.event.text, MAX_TOOL_STREAM_RETAINED_CHARS),
          startedAt: prev.startedAt,
        };
      } else {
        // Different tool mid-flush: push previous immediately so order is preserved.
        if (prev) dispatch({ type: 'toolStreamAppend', ...prev });
        pendingToolStream = {
          toolUseId: e.id,
          name: e.name,
          text: e.event.text,
          startedAt: Date.now(),
        };
      }
      scheduleFlush();
    });
    const offTool = events.on('tool.executed', (e) => {
      dispatch({ type: 'streamActivityFrame', frame: { type: 'tool.executed' } });
      recordToolExecuted(e.outputBytes);
      // Flush any coalesced tool stream before the completed entry lands.
      if (pendingToolStream) {
        dispatch({ type: 'toolStreamAppend', ...pendingToolStream });
        pendingToolStream = null;
      }
      // `delegate` renders its own readable start/finish lines via the
      // delegate.started / delegate.completed events below — skip the
      // generic tool entry so history doesn't also show the big JSON blob.
      if (e.name !== 'delegate') {
        const sageStats = pendingSageStats.get(e.name);
        // `view` names the WrongStack tool an ACP agent's call matches (its `name` is the
        // agent's title). The delegate card has its own renderer and input, so it keeps the title.
        const shown = e.view && e.view.name !== 'delegate' ? e.view : undefined;
        const addToolEntry = (output: string | undefined, copyOutput?: string): void => {
          const accessHint = networkAccessHint(e.name, e.ok, output);
          if (accessHint) dispatch({ type: 'addEntry', entry: { kind: 'warn', text: accessHint } });
          dispatch({
            type: 'addEntry',
            entry: {
              kind: 'tool',
              // An ACP agent's own call: shown as the WrongStack tool it matches.
              name: shown?.name ?? e.name,
              durationMs: e.durationMs,
              ok: e.ok,
              input: shown ? shown.input : e.input,
              output,
              ...(copyOutput !== undefined ? { copyOutput } : {}),
              // SAGE-injected memory travels beside the output preview so it
              // always renders as a memory block, never as tool text.
              ...(e.sage !== undefined ? { sageLines: e.sage } : {}),
              ...(sageStats !== undefined ? { sageStats } : {}),
              // Real model-visible sizes — forwarded so the size chip beside
              // the tool header can show what the model paid for instead of
              // the misleading preview-byte count we used to surface.
              outputBytes: e.outputBytes,
              outputTokens: e.outputTokens,
              outputLines: e.outputLines,
              resultRenderMode: agent.tools?.getResultRenderMode(shown?.name ?? e.name),
            },
          });
          dispatch({
            type: 'toolStreamClear',
            ...(e.id !== undefined ? { toolUseId: e.id } : {}),
            name: e.name,
          });
        };
        // A call a `tool_script` program made (id `<parent>~<n>`, core's
        // runNestedToolCall) hands its result back to the script, so no
        // tool_result with its id ever reaches the conversation either.
        const nestedCall = e.id !== undefined && /~\d+$/.test(e.id);
        const canonicalOutput =
          e.outsideConversation || nestedCall ? undefined : fullToolResultFromState(agent, e.id);
        if (e.outsideConversation || nestedCall) {
          // No tool_result will reach the conversation (an ACP leader ran
          // the call itself): waiting for one would never render the card.
          // Its whole result rides beside the preview for inspect and copy.
          addToolEntry(e.output, e.fullOutput);
        } else if (canonicalOutput !== undefined) {
          addToolEntry(canonicalOutput);
        } else if (e.id !== undefined && typeof state?.onChange === 'function') {
          // Core persists the session-event batch before appendMessage(), so a
          // microtask is too early here. The state change above is the exact
          // boundary at which the model-visible result becomes available.
          pendingToolEntries.set(e.id, { add: addToolEntry });
        } else {
          // Legacy/test hosts without observable conversation state only have
          // the transport preview available.
          addToolEntry(e.output);
        }
      } else {
        dispatch({
          type: 'toolStreamClear',
          ...(e.id !== undefined ? { toolUseId: e.id } : {}),
          name: e.name,
        });
      }
      pendingSageStats.delete(e.name);
      // Prefer the tool_use id (paired with `tool.started.id`) so parallel
      // same-name calls clear their own entry; the reducer still falls back
      // to the oldest matching name for legacy emit sites without an id.
      dispatch({ type: 'toolEnded', ...(e.id !== undefined ? { id: e.id } : {}), name: e.name });
      // Mirror into the leader-only counter so the AgentsMonitor's LEADER
      // row stays live even when no subagents exist.
      dispatch({ type: 'leaderToolEnd', name: e.name, ok: e.ok, durationMs: e.durationMs });
    });
    // The failed attempt may already have streamed part of a reply (a cut
    // connection, a mid-stream 5xx). A retry or fallback hop re-sends the
    // whole request, so without a reset the live tail showed the abandoned
    // partial glued to the fresh stream until the final response replaced it.
    const discardAbandonedStream = () => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) return;
      streamingTextRef.current = '';
      streamSegmentsRef.current = [];
      // A pending flush still runs (it may carry tool output); it simply
      // finds no text left to append.
      pendingDeltaRef.current = '';
      dispatch({ type: 'streamReset' });
    };
    const offPersistence = events.on('session.persistence', (e) => {
      if (e.sessionId !== agent.ctx.session.id) return;
      dispatch({
        type: 'addEntry',
        entry: e.degraded
          ? {
              kind: 'warn',
              text: 'Session save failed. Check disk space. Recent messages may be missing on resume.',
            }
          : { kind: 'info', text: 'Session saving resumed. Earlier history may be incomplete.' },
      });
    });
    const offProviderRouting = subscribeProviderRoutingEvents(events, {
      agent,
      dispatch,
      discardAbandonedStream,
    });
    // Per-iteration text flush. Without this, the entire run buffers all text
    // deltas in the live tail box and dumps them into history as ONE assistant
    // entry only after `agent.run()` returns. Tool results, in contrast, land
    // in history immediately via `tool.executed` — so a multi-iteration turn
    // renders as "all tools, then a wall of text" instead of the natural
    // text → tool → text → tool interleaving that matches the actual stream.
    //
    // We hook `provider.response` (fires once per LLM call, both for
    // intermediate `tool_use` stops and the final `end_turn`), rebuild canonical
    // segments from `e.content`, and commit them in stream order. The refs are
    // display-only and may be truncated. `runBlocks` becomes purely the loop
    // driver — it no longer adds the assistant entry, since the per-iteration
    // flushes have already done so.
    const offProvResp = events.on('provider.response', (e) => {
      if (activeRunGenerationRef.current !== sessionGenerationRef.current) return;
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      flush();
      dispatch({ type: 'streamActivityFrame', frame: { type: 'provider.response', payload: e } });
      recordProviderResponse();
      const segments = canonicalStreamSegments(e.content ?? []);
      const fallbackText = contentBlocksText(e.content);
      streamingTextRef.current = '';
      streamSegmentsRef.current = [];
      pendingDeltaRef.current = '';
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      dispatch({ type: 'streamReset' });
      // Does this response end the turn? A `tool_use` stop means the agent
      // loop runs again, so everything committed here is mid-turn prose and
      // must not surface a `<nextsteps>` panel. The check lives at the
      // response level, not per segment: `canonicalStreamSegments` drops
      // tool_use blocks, so `text → tool_use → text` collapses into a single
      // assistant segment and the tool call is invisible downstream.
      const final = isFinalTurnStopReason(e.stopReason);
      // Commit buffered segments in stream order. Each contiguous run of the
      // same kind becomes one history entry, so a turn that streamed
      // thinking → text → tool lands as THINKING then ASSISTANT before the
      // tool entry — matching what the user saw live. When no thinking was
      // emitted the segments array is a single assistant entry, preserving
      // the original single-commit behavior.
      for (const seg of segments) {
        if (seg.text.trim()) {
          dispatch({
            type: 'addEntry',
            entry:
              seg.kind === 'assistant'
                ? { kind: 'assistant', text: seg.text, final }
                : { kind: 'thinking', text: seg.text },
          });
          // Only assistant prose counts as "the reply was shown" — a
          // thinking-only turn must not suppress the finalText recovery.
          if (seg.kind === 'assistant') assistantCommittedThisRunRef.current = true;
        }
      }
      // If streaming segments were unavailable, commit only canonical provider
      // content. Never promote the bounded display tail to retained history.
      if (segments.length === 0 && fallbackText.trim()) {
        dispatch({ type: 'addEntry', entry: { kind: 'assistant', text: fallbackText, final } });
        assistantCommittedThisRunRef.current = true;
      }
    });
    const offConfirmNeeded = events.on('tool.confirm_needed', (e) => {
      // Only show the ConfirmPrompt component — no duplicate history entry needed.
      // The full ConfirmPrompt with y/n/a/d keys is rendered below;
      // the history placeholder was redundant.
      dispatch({
        type: 'confirmOpen',
        info: {
          toolUseId: e.toolUseId,
          toolName: e.tool.name,
          input: e.input,
          suggestedPattern: e.suggestedPattern,
          resolve: e.resolve,
          destructive: e.riskTier === 'destructive' || e.decisionSource === 'yolo_destructive',
          boundaryReason: e.boundaryReason,
          writeTargets: e.writeTargets,
        },
      });
    });
    const offConfirmResolved = events.on('tool.confirm_resolved', (e) => {
      dispatch({ type: 'confirmResolved', toolUseId: e.toolUseId });
    });
    const offTrustPersisted = events.on('trust.persisted', (e) => {
      const icon = e.decision === 'always' ? '✓' : '✗';
      const label = e.decision === 'always' ? 'always allowed' : 'denied';
      dispatch({
        type: 'addEntry',
        entry: {
          kind: 'info',
          text: `${icon} ${label}: ${e.tool}(${e.displayPattern ?? e.pattern})`,
        },
      });
    });
    // `delegate` lifecycle — a short "started" line so the wait doesn't look
    // idle, and a single success line on completion. Failures already land via
    // `subagent.task_completed` (use-subagent-events) with a compact human
    // status; printing e.summary here would double the death notice.
    const offDelegateStart = events.on('delegate.started', (e) => {
      dispatch({
        type: 'addEntry',
        entry: {
          kind: 'subagent',
          agentLabel: e.target,
          agentColor: 'magenta',
          icon: '▶',
          text: formatDelegateStartedText(e.task),
        },
      });
    });
    const offDelegateDone = events.on('delegate.completed', (e) => {
      if (!e.ok) return;
      const cost = e.costUsd && e.costUsd > 0 ? `$${e.costUsd.toFixed(4)}` : undefined;
      dispatch({
        type: 'addEntry',
        entry: {
          kind: 'subagent',
          agentLabel: e.target,
          agentColor: 'green',
          icon: '✓',
          text: formatDelegateSuccessText({
            summary: e.summary,
            iterations: e.iterations,
            toolCalls: e.toolCalls,
            durationMs: e.durationMs,
          }),
          detail: cost,
        },
      });
    });
    const offChimeraReport = events.onPattern('chimera.report_available', (_event, payload) => {
      const report = payload as {
        sessionId?: string | undefined;
        message?: string | undefined;
        hasActionableFindings?: boolean | undefined;
      };
      if (report.sessionId && report.sessionId !== agent.ctx.session.id) return;
      dispatch({
        type: 'addEntry',
        entry: {
          kind: report.hasActionableFindings === false ? 'info' : 'warn',
          text:
            report.message ??
            '🦂 Chimera report ready. No follow-up started; open the mailbox to inspect it.',
        },
      });
    });
    const offMemoryStale = events.on('memory.staled', (e) => {
      if (!memoryEventMatchesSession(e, agent.ctx.session.id)) return;
      dispatch({
        type: 'addEntry',
        entry: { kind: 'warn', text: `SAGE stale: ${e.memoryId} — ${e.reason}` },
      });
    });
    const offMemoryContradicted = events.on('memory.contradicted', (e) => {
      if (!memoryEventMatchesSession(e, agent.ctx.session.id)) return;
      dispatch({
        type: 'addEntry',
        entry: { kind: 'warn', text: `SAGE contradicted: ${e.memoryId}` },
      });
    });
    const offMemoryHygiene = events.on('memory.hygiene_completed', (e) => {
      if (!memoryEventMatchesSession(e, agent.ctx.session.id)) return;
      dispatch({
        type: 'addEntry',
        entry: {
          kind: 'info',
          text: `SAGE hygiene: ${e.examined} examined, ${e.deduplicated} deduplicated, ${e.staled} stale, ${e.archived} archived.`,
        },
      });
    });
    // Use the pattern API at the workspace package boundary: the running core
    // already emits this named event, while TUI may typecheck against the last
    // built core declarations until the next full workspace build.
    const offMemoryInjector = events.onPattern('memory.injector_run', (_event, payload) => {
      const e = payload as {
        outcome: 'injected' | 'empty' | 'error';
        trigger: string;
        toolName: string;
        candidates: number;
        contextPressure: number;
        injectedChars: number;
        error?: string | undefined;
        rejected: Record<
          'duplicate' | 'belowScore' | 'alreadyVisible' | 'cooldown' | 'budget',
          number
        >;
        queryPreview?: string | undefined;
        thresholds?: { minScore: number; minImportance: number; relationFloor: number } | undefined;
        activated: Array<{
          id: string;
          kind: string;
          text: string;
          score: number;
          relationStrength: number;
          anchors: string[];
          tags: string[];
          activationReasons: string[];
          importance: number;
          confidence: number;
          freshness: number;
          persistence: string;
          metadataScore?: number | undefined;
          scoreTerms?: Array<{ label: string; value: number }> | undefined;
        }>;
        injected: Array<{ id: string }>;
        sessionId?: string | undefined;
      };
      if (!memoryEventMatchesSession(e, agent.ctx.session.id)) return;
      setMemoryContextMonitor((current) =>
        applyMemoryInjectorRun(current, e as unknown as Record<string, unknown>),
      );
      if (e.injected.length > 0) {
        pendingSageStats.set(e.toolName, formatSageInjectionStats(e));
      }
      // Only a run with an error becomes a transcript entry. A successful one
      // is already on screen as the SAGE panel under the tool result, and an
      // empty one is the healthy gates-did-their-job case; both belong in the
      // context panel, which `setMemoryContextMonitor` above keeps current.
      // Dispatching them anyway and collapsing the card to null would leave
      // an invisible entry per tool call in history — one the layout engine
      // still budgets rows for, and one retention would carry forever.
      if (!e.error) return;
      dispatch({
        type: 'addEntry',
        entry: {
          kind: 'memory-activation',
          trigger: e.trigger,
          outcome: e.outcome,
          candidates: e.candidates,
          contextPressure: e.contextPressure,
          injectedChars: e.injectedChars,
          // The core event payload types declare these as REQUIRED, so the
          // `??` defaults are a stream-boundary fallback for legacy emitters
          // that omit them — not a current-build safety net.
          queryPreview: e.queryPreview ?? '',
          thresholds: e.thresholds ?? {
            minScore: DEFAULT_MIN_SCORE,
            minImportance: DEFAULT_MIN_IMPORTANCE,
            relationFloor: MIN_RELATION_STRENGTH,
          },
          activated: e.activated.map((item) => ({
            ...item,
            metadataScore: item.metadataScore ?? 0,
            scoreTerms: item.scoreTerms ?? [],
          })),
          injectedIds: e.injected.map((item) => item.id),
          rejected: e.rejected,
          ...(e.error ? { error: e.error } : {}),
        },
      });
    });
    const offMemoryContextSnapshot = events.onPattern(
      'memory.context_snapshot',
      (_event, payload) => {
        if (!memoryEventMatchesSession(payload, agent.ctx.session.id)) return;
        setMemoryContextMonitor((current) =>
          applyMemoryContextSnapshot(current, payload as Record<string, unknown>),
        );
      },
    );
    const offMemoryContextSession = events.on('session.started', (payload) => {
      // Require an explicit sessionId match — the widget-clear is destructive
      // and the permissive === undefined branch in memoryEventMatchesSession
      // would wipe the monitor for any legacy emitter that omits sessionId.
      const eventSessionId = (payload as { sessionId?: unknown } | undefined)?.sessionId;
      if (typeof eventSessionId !== 'string' || eventSessionId !== agent.ctx.session.id) return;
      setMemoryContextMonitor(emptyMemoryContextMonitor());
      // Drop any stashed SAGE stats for tools that never reached
      // `tool.executed` (cancelled, mismatch) so they can't ride the next
      // same-name tool result with stale numbers from the prior session.
      pendingSageStats.clear();
    });
    const offMemoryLifecycle = events.onPattern('memory.*', (event, payload) => {
      if (!memoryEventMatchesSession(payload, agent.ctx.session.id)) return;
      const lifecycle = memoryLifecycleEntry(event, payload as Record<string, unknown>);
      if (!lifecycle) return;
      dispatch({ type: 'addEntry', entry: { kind: 'memory-lifecycle', ...lifecycle } });
    });
    return () => {
      // Drain coalesced paint so the last tokens aren't lost on unmount/remount.
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      flush();
      offDelta();
      offThinking();
      offOutputProgress();
      offToolStart();
      offIterStart();
      offIterEnd();
      offToolProgress();
      offTool();
      offPersistence();
      offProviderRouting();
      offProvResp();
      offConfirmNeeded();
      offConfirmResolved();
      offTrustPersisted();
      offDelegateStart();
      offDelegateDone();
      offChimeraReport();
      offMemoryStale();
      offMemoryContradicted();
      offMemoryHygiene();
      offMemoryInjector();
      offMemoryContextSnapshot();
      offMemoryContextSession();
      offMemoryLifecycle();
      offStateChange?.();
      pendingToolEntries.clear();
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
    };
  }, [events, agent.ctx.session.id]);
}
