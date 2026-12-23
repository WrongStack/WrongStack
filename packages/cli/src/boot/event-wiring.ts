import { randomBytes } from 'node:crypto';
import type { EventBus, EventMap } from '@wrongstack/contracts/kernel';
import {
  reduceStreamActivity,
  type StreamActivity,
  streamActivityView,
} from '@wrongstack/contracts/types/stream-activity';
import { color, sanitizeTerminalText, writeErr } from '@wrongstack/core/utils';
import { Spinner } from '../spinner.js';

interface EventWiringRenderer {
  write(text: string): void;
  writeInfo?(text: string): void;
  writeWarning?(text: string): void;
  isSilent?(): boolean;
}

// Subscribe before registry startup, using the same teardown as the other CLI events.
function wireMcpDiagnostics({ evOn, renderer, tuiOwnsScreen }: WireEventWiringDeps): void {
  if (tuiOwnsScreen) return;
  const reportedDown = new Set<string>();
  const line = (value: string) => sanitizeTerminalText(value).replace(/[\r\n]+/g, ' ');
  const info = (text: string) => {
    if (!renderer.isSilent?.()) renderer.writeInfo?.(line(text));
  };
  // The registry already scrubs progress and logs. Never mirror the raw events too.
  evOn('mcp.activity', ({ name, text }: EventMap['mcp.activity']) => info(`MCP ${name}: ${text}`));
  evOn('mcp.catalog.changed', ({ name, kind }: EventMap['mcp.catalog.changed']) => {
    if (kind !== 'visibility') info(`MCP ${name}: ${kind} changed`);
  });
  evOn('mcp.server.disconnected', (e: EventMap['mcp.server.disconnected']) => {
    if (e.terminal !== true || reportedDown.has(e.name) || renderer.isSilent?.()) return;
    reportedDown.add(e.name);
    const reason = line(e.reason.split(/[\r\n]/, 1)[0] ?? '').trim() || 'unknown';
    const name = line(e.name);
    renderer.writeWarning?.(
      `MCP server "${name}" is not connected (${reason}); its tools are unavailable. Retry with /mcp restart ${name}.`,
    );
  });
  const onUp = ({ name }: EventMap['mcp.server.connected']) => {
    if (reportedDown.delete(name)) info(`MCP server "${name}" is connected again.`);
  };
  evOn('mcp.server.connected', onUp);
  evOn('mcp.server.reconnected', onUp);
}

export type EvOn = (
  event: string,
  // biome-ignore lint/suspicious/noExplicitAny: dynamic event dispatch — callers use typed payloads
  handler: (...args: any) => void,
) => void;

interface WireEventWiringDeps {
  evOn: EvOn;
  events: EventBus;
  renderer: EventWiringRenderer;
  getProvider: () => string;
  getModel: () => string;
  getSessionId: () => string;
  projectSlug: string;
  getActiveModeId: () => string;
  tuiOwnsScreen: boolean;
}

export interface EventWiring {
  setEffectiveMaxContext: (maxContext: number) => void;
}

/** Wire CLI spinner, live streaming, and client.status emission. */
export function wireEventWiring(deps: WireEventWiringDeps): EventWiring {
  const { evOn, events, renderer, projectSlug, getActiveModeId, getProvider, getModel } = deps;
  wireMcpDiagnostics(deps);
  let streamActivity: StreamActivity | null = null;
  // `enabled` overrides the spinner's own TTY check, so keep it here: a bare
  // `!tuiOwnsScreen` animated 80ms `\x1b[2K` frames into piped / CI stderr.
  const spinner = new Spinner(process.stderr, {
    enabled: !deps.tuiOwnsScreen && process.stderr.isTTY === true,
    activity: () => streamActivity,
  });
  let lastInputTokens = 0;
  let effectiveMaxContext = 0;
  let streamingActive = false;
  const cliClientId = `cli@${randomBytes(4).toString('hex')}`;
  let cliToolCalls = 0;
  let cliInputTokens = 0;
  let cliOutputTokens = 0;
  let cliCacheTokens = 0;
  let cliCostUsd = 0;

  const isCurrentSession = (sessionId?: string | undefined): boolean =>
    !sessionId || sessionId === deps.getSessionId();

  const updateSpinnerContext = (): void => {
    spinner.setContext(
      effectiveMaxContext > 0 && lastInputTokens > 0
        ? { used: lastInputTokens, max: effectiveMaxContext }
        : undefined,
    );
  };

  const closeStreamingLine = (): void => {
    if (!streamingActive) return;
    renderer.write('\n');
    streamingActive = false;
  };

  const stopSpinnerAndStreaming = (): void => {
    spinner.stop();
    closeStreamingLine();
  };

  const emitClientStatus = (): void => {
    events.emit('client.status', {
      clientType: 'cli',
      clientId: cliClientId,
      sessionId: deps.getSessionId(),
      projectHash: projectSlug,
      agentCount: 1,
      model: getModel(),
      mode: getActiveModeId(),
      toolCalls: cliToolCalls,
      inputTokens: cliInputTokens,
      outputTokens: cliOutputTokens,
      cacheTokens: cliCacheTokens,
      costUsd: cliCostUsd,
      timestamp: Date.now(),
      projectSlug,
    });
  };

  evOn(
    'provider.response',
    (e: {
      sessionId?: string | undefined;
      usage?: { input?: number; output?: number };
      agentOwned?: true | undefined;
    }) => {
      if (!isCurrentSession(e.sessionId)) return;
      if (!e.agentOwned) lastInputTokens = e.usage?.input ?? 0;
      updateSpinnerContext();
      spinner.stop();
      streamActivity = reduceStreamActivity(streamActivity, {
        type: 'provider.response',
        payload: e,
      });
      if (streamActivity && !deps.tuiOwnsScreen && process.stderr.isTTY === true) {
        closeStreamingLine();
        const view = streamActivityView(streamActivity);
        writeErr(color.dim(`  ↑ ${view.countLabel} · ${view.speedLabel} · ${view.elapsedLabel}\n`));
      }
    },
  );

  evOn(
    'ctx.pct',
    (event: { sessionId?: string | undefined; tokens: number; maxContext: number }) => {
      if (!isCurrentSession(event.sessionId)) return;
      lastInputTokens = event.tokens;
      effectiveMaxContext = event.maxContext;
      updateSpinnerContext();
    },
  );

  evOn('iteration.started', (e: { sessionId?: string | undefined; index?: number }) => {
    if (!isCurrentSession(e.sessionId)) return;
    if (e.index === 1) streamActivity = null;
    streamActivity = reduceStreamActivity(streamActivity, { type: 'iteration.started' });
    updateSpinnerContext();
    spinner.start(color.dim(`${getProvider()}/${getModel()} thinking…`));
  });
  evOn('error', (e: { sessionId?: string | undefined }) => {
    if (!isCurrentSession(e.sessionId)) return;
    spinner.stop();
    streamActivity = reduceStreamActivity(streamActivity, { type: 'run.result' });
  });

  evOn('session.ended', (e: { sessionId?: string | undefined }) => {
    if (isCurrentSession(e.sessionId)) streamActivity = null;
  });
  evOn(
    'provider.output_progress',
    (p: { sessionId?: string | undefined; tokens: number; durationMs: number }) => {
      if (!isCurrentSession(p.sessionId)) return;
      streamActivity = reduceStreamActivity(streamActivity, {
        type: 'provider.output_progress',
        payload: p,
      });
    },
  );
  evOn('provider.thinking_delta', (p: { sessionId?: string | undefined; text: string }) => {
    if (!isCurrentSession(p.sessionId)) return;
    streamActivity = reduceStreamActivity(streamActivity, {
      type: 'provider.thinking_delta',
      payload: p,
    });
  });

  evOn('provider.text_delta', (p: { sessionId?: string | undefined; text: string }) => {
    if (!isCurrentSession(p.sessionId)) return;
    streamActivity = reduceStreamActivity(streamActivity, {
      type: 'provider.text_delta',
      payload: p,
    });
    if (!streamingActive) {
      spinner.stop();
      streamingActive = true;
    }
    // Model output is untrusted terminal text. Per-delta is enough even when a
    // sequence spans chunks: the ESC byte itself never survives.
    renderer.write(sanitizeTerminalText(p.text));
  });
  evOn('iteration.completed', (e: { sessionId?: string | undefined }) => {
    if (!isCurrentSession(e.sessionId)) return;
    closeStreamingLine();
  });

  evOn('session.persistence', (e: EventMap['session.persistence']) => {
    if (deps.tuiOwnsScreen || !isCurrentSession(e.sessionId)) return;
    writeErr(
      e.degraded
        ? color.yellow(
            'Session save failed. Check disk space. Recent messages may be missing on resume.\n',
          )
        : color.dim('Session saving resumed. Earlier history may be incomplete.\n'),
    );
  });

  evOn(
    'provider.retry',
    (p: {
      sessionId?: string | undefined;
      delayMs: number;
      attempt: number;
      description: string;
    }) => {
      if (!isCurrentSession(p.sessionId)) return;
      stopSpinnerAndStreaming();
      const secs = (p.delayMs / 1000).toFixed(p.delayMs >= 1000 ? 1 : 2);
      writeErr(color.yellow(`  ⟳ retry ${p.attempt} in ${secs}s — ${p.description}\n`));
      spinner.start(color.dim(`${getProvider()}/${getModel()} thinking…`));
    },
  );

  evOn(
    'provider.fallback',
    (p: {
      sessionId?: string | undefined;
      status: number;
      to: { providerId: string; model: string };
      contextWindowWarning?:
        | { fromMaxContext: number; toMaxContext: number; currentTokens?: number | undefined }
        | undefined;
    }) => {
      if (!isCurrentSession(p.sessionId)) return;
      stopSpinnerAndStreaming();
      const contextWarning = p.contextWindowWarning
        ? `  ⚠ smaller context window: ${p.contextWindowWarning.fromMaxContext.toLocaleString('en-US')} → ${p.contextWindowWarning.toMaxContext.toLocaleString('en-US')} tokens${
            p.contextWindowWarning.currentTokens
              ? `; current request ≈ ${p.contextWindowWarning.currentTokens.toLocaleString('en-US')} tokens (${Math.round((p.contextWindowWarning.currentTokens / p.contextWindowWarning.toMaxContext) * 100)}% of new window)`
              : ''
          }\n`
        : '';
      writeErr(
        color.yellow(
          `  ↻ rate-limited (${p.status}) — switched to ${p.to.providerId}/${p.to.model}\n${contextWarning}`,
        ),
      );
      spinner.start(color.dim(`${p.to.providerId}/${p.to.model} thinking…`));
    },
  );

  evOn(
    'provider.model_rerouted',
    (p: { sessionId?: string | undefined; requested: string; served: string; reason?: string }) => {
      if (!isCurrentSession(p.sessionId)) return;
      stopSpinnerAndStreaming();
      writeErr(
        color.yellow(
          `  ⚠ server answered with ${p.served} instead of ${p.requested}${p.reason ? ` — ${p.reason}` : ''}\n`,
        ),
      );
    },
  );

  evOn('provider.error', (p: { sessionId?: string | undefined; description: string }) => {
    if (!isCurrentSession(p.sessionId)) return;
    stopSpinnerAndStreaming();
    writeErr(color.red(`  ✗ ${p.description}\n`));
  });

  evOn('tool.executed', (e: { sessionId?: string | undefined }) => {
    if (!isCurrentSession(e.sessionId)) return;
    cliToolCalls++;
    emitClientStatus();
  });

  evOn(
    'provider.response',
    (e: {
      sessionId?: string | undefined;
      usage?: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number };
    }) => {
      if (!isCurrentSession(e.sessionId)) return;
      if (e.usage) {
        cliInputTokens = e.usage.input ?? cliInputTokens;
        cliOutputTokens = e.usage.output ?? cliOutputTokens;
        cliCacheTokens = (e.usage.cacheRead ?? 0) + (e.usage.cacheWrite ?? 0);
      }
      emitClientStatus();
    },
  );

  evOn('token.accounted', (e: { sessionId?: string | undefined; cost: { total: number } }) => {
    if (!isCurrentSession(e.sessionId)) return;
    cliCostUsd = e.cost.total;
    emitClientStatus();
  });
  evOn('iteration.completed', (e: { sessionId?: string | undefined }) => {
    if (!isCurrentSession(e.sessionId)) return;
    emitClientStatus();
  });
  emitClientStatus();

  return {
    setEffectiveMaxContext: (maxContext: number): void => {
      effectiveMaxContext = maxContext;
      updateSpinnerContext();
    },
  };
}
