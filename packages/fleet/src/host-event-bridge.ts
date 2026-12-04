import * as path from 'node:path';
import type { EventBus } from '@wrongstack/contracts/kernel';
import type { SubagentConfig, TokenCounter, Usage } from '@wrongstack/contracts/types';

const BRIDGE_TEXT_CAP = 360;
const BRIDGE_OUTPUT_CAP = 4_096;
const BRIDGE_ARRAY_MAX_ITEMS = 20;
const BRIDGE_ARRAY_ITEM_CAP = 120;
/**
 * A `patch` body is kept (not just its totals) because it is the only
 * per-file evidence the call ever carries: one call can address several
 * files, and the aggregate `addedLines`/`removedLines` below cannot be split
 * back apart once the body is gone. Capped so a multi-MB diff still cannot
 * cross the fan-out boundary — the same reason every other body is dropped.
 */
const BRIDGE_PATCH_CAP = 64 * 1024;

function compactText(value: string, cap = BRIDGE_TEXT_CAP): string {
  if (value.length <= cap) return value;
  let end = Math.max(0, cap - 1);
  if (end > 0) {
    const code = value.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return `${value.slice(0, end)}…`;
}

function lineCount(value: string): number {
  if (value.length === 0) return 0;
  const lines = value.split(/\r?\n/);
  // A trailing newline TERMINATES the last line; `split` leaves a phantom empty
  // element for it, inflating `inputLines`/`newLines`/`oldLines` (and the
  // host's activity totals) by one for content that ends with a newline. Same
  // rule as `read`'s `total_lines` and `sizeSignals`.
  if (value.endsWith('\n') && lines.at(-1) === '') lines.pop();
  return lines.length;
}

/** Hunk header; an omitted line count means one line, per unified-diff convention. */
const HUNK_HEADER_RE = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

function patchDelta(value: string): { addedLines: number; removedLines: number } {
  let addedLines = 0;
  let removedLines = 0;
  const hunkStart = value.indexOf('@@');
  if (hunkStart === -1) return { addedLines, removedLines };
  const lines = value.slice(hunkStart).split(/\r?\n/);
  // Header detection is hunk-aware (canonical rule: core countUnifiedDiffLines).
  // Inside a hunk, `--- x` / `+++ y` are CONTENT — `git diff` renders a removed
  // `-- x` that way, and an added `++ y`. Skipping an adjacent pair there lost
  // BOTH counts from the host's added/removed totals. A pair is a file header
  // only outside a hunk, or once the hunk's declared lines are consumed (the
  // multi-file patch case).
  let inHunk = false;
  let oldLeft = 0;
  let newLeft = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const hunk = HUNK_HEADER_RE.exec(line);
    if (hunk) {
      inHunk = true;
      oldLeft = hunk[1] === undefined ? 1 : Number(hunk[1]);
      newLeft = hunk[2] === undefined ? 1 : Number(hunk[2]);
      continue;
    }
    const outsideHunk = !inHunk || (oldLeft <= 0 && newLeft <= 0);
    if (outsideHunk && line.startsWith('--- ') && lines[index + 1]?.startsWith('+++ ')) {
      index += 1;
      continue;
    }
    if (line.startsWith('+')) {
      addedLines += 1;
      if (inHunk) newLeft -= 1;
    } else if (line.startsWith('-')) {
      removedLines += 1;
      if (inHunk) oldLeft -= 1;
    } else if (inHunk && (line.startsWith(' ') || line === '')) {
      // A blank source line's context marker is a single space, which some
      // producers deliver as an empty string. It consumes one line per side, or
      // the hunk never exhausts and the next file's header reads as content.
      oldLeft -= 1;
      newLeft -= 1;
    }
  }
  return { addedLines, removedLines };
}

/**
 * Bound tool inputs before they cross from a subagent EventBus into the host.
 * File bodies and patches can be multi-megabyte; the host only needs their
 * metadata and size/line signals for live activity views.
 */
export function compactBridgeToolInput(input: unknown): unknown {
  if (Array.isArray(input)) {
    return {
      _arrayLength: input.length,
      items: input.slice(0, BRIDGE_ARRAY_MAX_ITEMS).map((item) => {
        if (typeof item === 'string') return compactText(item, BRIDGE_ARRAY_ITEM_CAP);
        if (typeof item === 'number' || typeof item === 'boolean' || item === null) return item;
        if (Array.isArray(item)) return `[Array(${item.length})]`;
        if (typeof item === 'object') return '[Object]';
        return compactText(String(item), BRIDGE_ARRAY_ITEM_CAP);
      }),
    };
  }
  if (!input || typeof input !== 'object') {
    return typeof input === 'string' ? compactText(input) : input;
  }

  const source = input as Record<string, unknown>;
  const compact: Record<string, unknown> = {};
  for (const key of [
    'file_path',
    'filePath',
    'path',
    'filename',
    'target_file',
    'targetFile',
    'line',
    'start_line',
    'startLine',
    'end_line',
    'endLine',
    'offset',
    'limit',
    'command',
    'cmd',
    'url',
    'href',
    'uri',
    'query',
    'pattern',
  ]) {
    const value = source[key];
    if (typeof value === 'string') compact[key] = compactText(value);
    else if (typeof value === 'number' || typeof value === 'boolean') compact[key] = value;
  }

  const content = [source['content'], source['text'], source['data']].find(
    (value): value is string => typeof value === 'string',
  );
  const oldText = [source['old_string'], source['oldString'], source['search']].find(
    (value): value is string => typeof value === 'string',
  );
  const newText = [source['new_string'], source['newString'], source['replacement']].find(
    (value): value is string => typeof value === 'string',
  );
  const patch = [source['patch'], source['diff']].find(
    (value): value is string => typeof value === 'string',
  );
  const bodies = [content, oldText, newText, patch].filter(
    (value): value is string => value !== undefined,
  );
  if (bodies.length > 0) {
    compact['_bodyBytes'] = bodies.reduce(
      (total, value) => total + Buffer.byteLength(value, 'utf8'),
      0,
    );
  }
  if (content !== undefined) compact['inputLines'] = lineCount(content);
  if (oldText !== undefined) compact['oldLines'] = lineCount(oldText);
  if (newText !== undefined) compact['newLines'] = lineCount(newText);
  if (patch !== undefined) {
    // Unlike every other body, the diff is PRESERVED (bounded): it is the only
    // per-file evidence the call carries, since one patch can address several
    // files and the aggregate below cannot be split back apart afterwards.
    // Downstream file-activity accounting parses it to attribute each file.
    compact['patch'] = compactText(patch, BRIDGE_PATCH_CAP);
    if (typeof source['strip'] === 'number') compact['strip'] = source['strip'];
    const delta = patchDelta(patch);
    compact['addedLines'] = delta.addedLines;
    compact['removedLines'] = delta.removedLines;
  }
  return compact;
}

function compactBridgeToolOutput(output: string | undefined): string | undefined {
  return output === undefined ? undefined : compactText(output, BRIDGE_OUTPUT_CAP);
}

export function installSubagentEventBridge(opts: {
  events: EventBus;
  hostEvents: EventBus;
  hostSessionId: string;
  projectRoot: string;
  effectiveCfg: SubagentConfig;
  subCfg: SubagentConfig;
  /** The subagent's own counter, for the cumulative snapshot on each emit. */
  tokenCounter?: Pick<TokenCounter, 'total'> | undefined;
  /** Routed provider/model, used when an event omits its own. */
  subagentProvider?: string | undefined;
  subagentModel?: string | undefined;
}): () => void {
  const {
    events,
    hostEvents,
    hostSessionId,
    projectRoot,
    effectiveCfg,
    subCfg,
    tokenCounter,
    subagentProvider,
    subagentModel,
  } = opts;
  const subagentId = (): string => effectiveCfg.id ?? effectiveCfg.name ?? 'subagent';
  const agentName = (name?: string | undefined): string => name ?? subCfg.name;

  const offToolStartedBridge = events.on('tool.started', (e) => {
    hostEvents.emit('subagent.tool_started', {
      sessionId: hostSessionId,
      agentSessionId: e.sessionId,
      subagentId: subagentId(),
      agentName: agentName(e.agentName),
      traceId: e.traceId,
      id: e.id,
      name: e.name,
      input: compactBridgeToolInput(e.input),
    });
  });

  const offToolProgressBridge = events.on('tool.progress', (e) => {
    if (e.event.type !== 'file_changed') return;
    const rawPath =
      e.event.path ??
      (typeof e.event.data?.['path'] === 'string' ? e.event.data['path'] : undefined);
    if (!rawPath) return;
    const filePath = path.normalize(
      path.isAbsolute(rawPath) ? rawPath : path.resolve(projectRoot, rawPath),
    );
    hostEvents.emit('file.activity', {
      filePath,
      operation: e.event.operation ?? 'edit',
      phase: 'changed',
      source: 'deterministic',
      at: Date.now(),
      sessionId: hostSessionId,
      traceId: e.traceId,
      agentId: subagentId(),
      agentName: agentName(e.agentName),
      toolUseId: e.id,
      toolName: e.name,
      line: e.event.line,
      endLine: e.event.endLine,
    });
  });

  const offToolBridge = events.on('tool.executed', (e) => {
    hostEvents.emit('subagent.tool_executed', {
      sessionId: hostSessionId,
      agentSessionId: e.sessionId,
      subagentId: subagentId(),
      agentName: agentName(e.agentName),
      traceId: e.traceId,
      id: e.id,
      name: e.name,
      durationMs: e.durationMs,
      ok: e.ok,
      ...(e.settlement === 'blocked_by_hook' ? { blockedByHook: true } : {}),
      input: compactBridgeToolInput(e.input),
      output: compactBridgeToolOutput(e.output),
      outputBytes: e.outputBytes,
      outputTokens: e.outputTokens,
      outputLines: e.outputLines,
    });
  });

  const offSummaryBridge = events.on('subagent.iteration_summary', (e) => {
    hostEvents.emit('subagent.iteration_summary', {
      ...e,
      sessionId: hostSessionId,
      subagentId: subagentId(),
    });
  });

  const offCtxBridge = events.on('ctx.pct', (e) => {
    hostEvents.emit('subagent.ctx_pct', {
      sessionId: hostSessionId,
      subagentId: subagentId(),
      load: e.load,
      tokens: e.tokens,
      maxContext: e.maxContext,
    });
  });

  // ── Token + provider attribution ────────────────────────────────────────
  // These are the events that made subagent spend invisible. Chronicle's
  // adapters subscribe to the HOST bus; a subagent's `token.accounted` and
  // `provider.attempt.*` are emitted on its private bus and stopped there. A
  // 287 MB journal held 2,402 `token.accounted` rows and 2,033
  // `provider.attempt.completed` rows — every single one attributed to the
  // leader, while 419 distinct subagents showed up in the `subagent.*` family
  // with no spend or reliability data attached to any of them.
  //
  // Re-namespaced rather than re-emitted verbatim, for the same reason
  // `tool.executed` becomes `subagent.tool_executed` above: host subscribers
  // of `provider.attempt.*` and `token.accounted` (statusline, cost bridge,
  // fallback management, the leader's own status tracker) treat them as
  // LEADER activity. Replaying subagent events under those names would make
  // the leader's own numbers wrong to fix the subagents'. Chronicle's domain
  // adapter picks the new names up through the `subagent.` prefix and reads
  // `subagentId` into `scope.agentId` plus `provider`/`model` into `runtime`.
  const offTokenBridge = events.on('token.accounted', (e) => {
    hostEvents.emit('subagent.token_accounted', {
      sessionId: hostSessionId,
      subagentId: subagentId(),
      agentName: agentName(),
      provider: e.provider ?? subagentProvider,
      model: e.model ?? subagentModel,
      // The subagent counter's own running total, not the leader's.
      usage: tokenCounter ? tokenCounter.total() : e.usage,
      deltaUsage: e.deltaUsage,
      deltaCost: e.deltaCost,
      cost: e.cost,
    });
  });

  const bridgeAttempt = (
    outcome: 'started' | 'completed' | 'failed',
    e: {
      attempt?: number | undefined;
      providerId?: string | undefined;
      model?: string | undefined;
      durationMs?: number | undefined;
      stopReason?: string | undefined;
      usage?: Usage | undefined;
      description?: string | undefined;
      status?: number | undefined;
      failureKind?: string | undefined;
      retryable?: boolean | undefined;
      retryScheduled?: boolean | undefined;
      retryDelayMs?: number | undefined;
      traceId?: string | undefined;
      logicalRequestId?: string | undefined;
      promptManifestId?: string | undefined;
      attemptId?: string | undefined;
    },
  ): void => {
    hostEvents.emit('subagent.provider_attempt', {
      sessionId: hostSessionId,
      subagentId: subagentId(),
      agentName: agentName(),
      outcome,
      provider: e.providerId ?? subagentProvider,
      model: e.model ?? subagentModel,
      attempt: e.attempt,
      durationMs: e.durationMs,
      stopReason: e.stopReason,
      usage: e.usage,
      description: e.description,
      status: e.status,
      failureKind: e.failureKind,
      retryable: e.retryable,
      retryScheduled: e.retryScheduled,
      retryDelayMs: e.retryDelayMs,
      traceId: e.traceId,
      logicalRequestId: e.logicalRequestId,
      promptManifestId: e.promptManifestId,
      attemptId: e.attemptId,
    });
  };
  const offAttemptStarted = events.on('provider.attempt.started', (e) =>
    bridgeAttempt('started', e),
  );
  const offAttemptCompleted = events.on('provider.attempt.completed', (e) =>
    bridgeAttempt('completed', e),
  );
  const offAttemptFailed = events.on('provider.attempt.failed', (e) => bridgeAttempt('failed', e));
  const offLoopBridge = events.on('tool.loop_detected', (e) => {
    hostEvents.emit('subagent.loop_detected', {
      sessionId: hostSessionId,
      subagentId: subagentId(),
      agentName: agentName(),
      provider: e.ctx.provider.id,
      model: e.ctx.model,
      tools: compactText(e.tools),
      repeatCount: e.repeatCount,
      iteration: e.iteration,
      kind: e.kind,
      action: e.action,
      scope: e.scope,
    });
  });

  return () => {
    offToolStartedBridge();
    offToolProgressBridge();
    offToolBridge();
    offSummaryBridge();
    offCtxBridge();
    offTokenBridge();
    offAttemptStarted();
    offAttemptCompleted();
    offAttemptFailed();
    offLoopBridge();
  };
}
