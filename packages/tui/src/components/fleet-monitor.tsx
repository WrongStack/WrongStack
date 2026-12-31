import type React from 'react';
import { useEffect, useState } from 'react';
import { displayWidth, padDisplayEnd } from '../terminal-width.js';
import { fitPanelId, fitPanelPhrase, panelIcons, PanelHint } from './panel-chrome.js';
import type { FleetEntry } from '../app-state.js';
import { Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import { usePanelInput, MonitorShell, useMonitorSize } from './monitor-shell.js';
import { fmtElapsed, fmtRatioPct } from './status-bar-format.js';

function shortSessionId(sessionId: string): string {
  const leaf = sessionId.split('/').pop() ?? sessionId;
  return fitPanelId(leaf, 13);
}

interface FleetMonitorProps {
  entries: Record<string, FleetEntry>;
  /** Fleet-wide accumulated cost. */
  totalCost: number;
  /** Fleet-wide token totals, when available. */
  totalTokens?: { input: number; output: number };
  /** Concurrency ceiling for the gauge. */
  maxConcurrent?: number | undefined;
  /** 1s clock tick so elapsed times + sparklines stay live. */
  nowTick: number;
  /** Active or completed collaborative debugging session. */
  collabSession?: {
    sessionId: string | null;
    bugCount: number;
    planCount: number;
    evalCount: number;
    overallVerdict: 'approve' | 'needs_revision' | 'reject' | null;
    timeline: Array<{ at: number; icon: string; color: string; text: string }>;
    startedAt: number | null;
  } | null;
}

const STATUS: Record<FleetEntry['status'], { icon: string; color: string }> = {
  idle: { icon: '○', color: theme.textMuted },
  running: { icon: '▶', color: theme.warn },
  success: { icon: '✓', color: theme.success },
  failed: { icon: '✗', color: theme.error },
  timeout: { icon: '⏱', color: theme.warn },
  stopped: { icon: '⊘', color: theme.textMuted },
};

const SPARK = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

/**
 * Bucket recent tool executions into a fixed number of time bins ending at
 * `now`, returning a per-bin count. Drives the per-agent activity sparkline
 * in the Agents (live) monitor; exported here because it was historically
 * defined alongside the fleet monitor.
 */
export function bucketActivity(
  recentTools: ReadonlyArray<{ at: number }>,
  now: number,
  bins = 12,
  binMs = 2000,
): number[] {
  const out = new Array<number>(bins).fill(0);
  const windowStart = now - bins * binMs;
  for (const t of recentTools) {
    if (t.at < windowStart || t.at > now) continue;
    let idx = Math.floor((t.at - windowStart) / binMs);
    if (idx < 0) idx = 0;
    if (idx >= bins) idx = bins - 1;
    out[idx] = (out[idx] ?? 0) + 1;
  }
  return out;
}

/** Render a numeric series as a unicode sparkline. */
export function sparkline(values: number[]): string {
  if (values.length === 0) return '';
  const max = Math.max(1, ...values);
  return values
    .map((v) => {
      if (v <= 0) return SPARK[0];
      const idx = Math.min(SPARK.length - 1, Math.ceil((v / max) * (SPARK.length - 1)));
      return SPARK[idx];
    })
    .join('');
}

function fmtTokens(n: number): string {
  if (n < 1000) return String(n);
  const k = (n / 1000).toFixed(1);
  // 999_950 rounds to "1000.0k" — that is the next unit.
  if (n < 1_000_000 && Number(k) < 1000) return `${k}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

function fmtCost(n: number): string {
  if (n === 0) return '—';
  return `$${n.toFixed(4)}`;
}

/**
 * Compact `provider:model` label for the monitors. Strips any `provider/`
 * prefix from the model id and keeps it terminal-friendly. Returns '' when
 * neither is known (e.g. a leader entry before the first request resolves).
 * Shared by the Agents (Ctrl+G) and Fleet (Ctrl+F) monitors.
 */
export function fmtModelLabel(provider?: string, model?: string): string {
  if (!model && !provider) return '';
  const short = model
    ? model.includes('/')
      ? model.slice(model.lastIndexOf('/') + 1)
      : model
    : '?';
  return provider ? `${provider}:${short}` : short;
}

/**
 * Fleet orchestration dashboard (Ctrl+F). Concurrency gauge, fleet totals,
 * a compact one-line-per-agent table, and a recent-events timeline. Live
 * per-agent context (current tool / streaming tail) lives in the Agents
 * monitor (Ctrl+G) — this view is for "how the fleet is doing overall".
 *
 * Prunes terminal agents older than TERMINAL_TTL_MS from the table and
 * timeline to prevent unbounded growth in long-running sessions.
 */
export function FleetMonitor({
  entries,
  totalCost,
  totalTokens,
  maxConcurrent = 4,
  nowTick,
  collabSession,
}: FleetMonitorProps): React.ReactElement {
  const size = useMonitorSize();
  const width = size.contentWidth;
  const rows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const [page, setPage] = useState(0);
  /** Terminal agents older than this are excluded from table + timeline. */
  const TERMINAL_TTL_MS = 5 * 60_000; // 5 minutes

  const all = Object.values(entries);

  // Counts from ALL entries (accurate totals).
  const running = all.filter((e) => e.status === 'running');
  const idle = all.filter((e) => e.status === 'idle').length;
  const done = all.filter((e) => e.status === 'success').length;
  const failed = all.filter((e) => e.status === 'failed' || e.status === 'timeout').length;

  // Table: live agents + recently-finished terminal agents only. This
  // prevents old terminal entries from bloating the render loop.
  const recent = all.filter((e) => {
    if (e.status === 'running' || e.status === 'idle') return true;
    return nowTick - e.lastEventAt < TERMINAL_TTL_MS;
  });

  // Sort: running → idle → recently-finished (newest first).
  const ordered = [...recent].sort((a, b) => {
    const ra = a.status === 'running' ? 0 : a.status === 'idle' ? 1 : 2;
    const rb = b.status === 'running' ? 0 : b.status === 'idle' ? 1 : 2;
    if (ra !== rb) return ra - rb;
    if (ra === 2) return b.lastEventAt - a.lastEventAt;
    return a.startedAt - b.startedAt;
  });
  // Capacity and the latest collaboration verdict have one fixed row each.
  const showCollab = Boolean(collabSession && rows >= 3);
  const showCapacity = rows >= 2 || !ordered.length;
  const room = Math.max(1, rows - Number(showCapacity) - Number(showCollab));
  const agentLimit = Math.min(12, room);
  const lastPage = Math.max(0, Math.ceil(ordered.length / agentLimit) - 1);
  const currentPage = Math.min(page, lastPage);
  useEffect(() => setPage((value) => Math.min(value, lastPage)), [lastPage]);
  const start = currentPage * agentLimit;
  const shown = ordered.slice(start, start + agentLimit);
  usePanelInput((_input, key) => {
    if (key.ctrl || key.meta) return;
    if (key.pageUp || key.pageDown)
      setPage((value) =>
        Math.max(0, Math.min(lastPage, Math.min(lastPage, value) + (key.pageUp ? -1 : 1))),
      );
  });

  // Stale terminal count for the user so they know we pruned.
  const staleTerminal = all.length - recent.length;

  // Timeline: only from recent agents, newest first.
  const events: Array<{ at: number; icon: string; color: string; text: string }> = [];
  for (const e of recent) {
    events.push({ at: e.startedAt, icon: '●', color: theme.accent, text: `${e.name} spawned` });
    if (e.status !== 'running' && e.status !== 'idle') {
      const s = STATUS[e.status];
      const reason = e.failureReason ? ` [${e.failureReason}]` : '';
      events.push({
        at: e.lastEventAt,
        icon: s.icon,
        color: s.color,
        text: `${e.name} ${e.status} (${e.toolCalls}t)${reason}`,
      });
    }
    if (e.budgetWarning) {
      events.push({
        at: e.budgetWarning.at,
        icon: '⚡',
        color: theme.warn,
        text: `${e.name} ${e.budgetWarning.kind} ${e.budgetWarning.used}/${e.budgetWarning.limit}`,
      });
    }
  }
  events.sort((a, b) => b.at - a.at);
  const extraRows = Math.max(0, room - Math.max(1, shown.length));
  const collabEvents = collabSession?.timeline.slice(0, Math.min(3, extraRows)) ?? [];
  const timeline = events.slice(0, Math.min(5, Math.max(0, extraRows - collabEvents.length - 1)));
  const summary = [
    failed && failed + ' failed',
    done && done + ' done',
    idle && idle + ' idle',
    staleTerminal && staleTerminal + ' archived',
  ].filter(Boolean);
  while (summary.length && displayWidth(summary.join(' · ')) > width - 18) summary.pop();
  const capacity = 'CAPACITY ' + running.length + '/' + maxConcurrent;
  const tokens =
    totalTokens && (totalTokens.input || totalTokens.output)
      ? panelIcons
        ? fmtTokens(totalTokens.input) + '↑ ' + fmtTokens(totalTokens.output) + '↓'
        : 'in ' + fmtTokens(totalTokens.input) + ' · out ' + fmtTokens(totalTokens.output)
      : '';
  const cost =
    totalCost && displayWidth(capacity + fmtCost(totalCost)) + 3 <= width ? fmtCost(totalCost) : '';
  const showTokens = tokens && displayWidth(capacity + tokens + cost) + 6 <= width;
  const footer = lastPage
    ? currentPage + 1 + '/' + (lastPage + 1) + ' · PgUp/Dn · F2/Esc'
    : width >= 52
      ? 'F2/Esc close · /fleet dispatch · /fleet status'
      : 'F2/Esc close';
  const verdict = collabSession?.overallVerdict;
  const collabHeader = ['COLLAB', verdict?.replace('_', ' ').toUpperCase()]
    .filter(Boolean)
    .join(' · ');
  const collabInfo = collabSession
    ? [
        collabSession.bugCount + ' bugs',
        collabSession.planCount + ' plans',
        collabSession.evalCount + ' reviews',
        collabSession.sessionId && shortSessionId(collabSession.sessionId),
      ].filter(Boolean)
    : [];
  while (collabInfo.length && displayWidth(collabHeader + ' · ' + collabInfo.join(' · ')) > width)
    collabInfo.pop();

  // Measure only this page. Optional columns must leave room for both identity and activity.
  const workers = shown.map((e) => {
    const age =
      fmtElapsed(Math.max(0, nowTick - (e.status === 'running' ? e.startedAt : e.lastEventAt))) +
      (e.status === 'running' ? '' : ' ago');
    const metrics =
      'L' +
      e.iterations +
      ' ' +
      e.toolCalls +
      't' +
      (e.ctxPct !== undefined ? ' ' + fmtRatioPct(e.ctxPct) : '') +
      (e.extensions ? ' +' + e.extensions : '');
    const model = fmtModelLabel(e.provider, e.model);
    const status = e.status === 'success' ? 'done' : e.status;
    const action = e.status === 'running' && e.currentTool ? e.currentTool.name : status;
    const activity =
      e.budgetWarning && e.status === 'running'
        ? e.budgetWarning.kind + ' ' + e.budgetWarning.used + '/' + e.budgetWarning.limit
        : e.failureReason && (e.status === 'failed' || e.status === 'timeout')
          ? e.failureReason.toLowerCase().includes(status)
            ? e.failureReason
            : status + ' · ' + e.failureReason
          : action;

    return { e, age, metrics, model, activity, price: e.cost ? fmtCost(e.cost) : '' };
  });
  const widest = (key: 'model' | 'age' | 'metrics' | 'price' | 'activity') =>
    Math.max(0, ...workers.map((row) => displayWidth(row[key])));
  const modelWidth = width >= 96 ? Math.min(17, widest('model')) : 0;
  const metricsWidth = width >= 64 ? Math.min(19, widest('metrics')) : 0;
  const ageWidth = width >= 52 ? widest('age') : 0;
  const priceWidth = width >= 85 ? widest('price') : 0;
  const reserved = [modelWidth, metricsWidth, ageWidth, priceWidth].reduce(
    (n, w) => n + (w ? w + 2 : 0),
    0,
  );
  const available = Math.max(2, width - reserved - 2);
  const actionWidth = Math.max(1, Math.min(widest('activity'), Math.floor(available * 0.52)));
  const nameWidth = available - actionWidth;
  return (
    <MonitorShell
      accent={theme.monitor.fleet}
      icon={glyphs.fleet}
      title="FLEET CONTROL"
      right={
        summary.length ? (
          <Text color={failed ? theme.error : theme.textSecondary} wrap="truncate-end">
            {summary.join(' · ')}
          </Text>
        ) : null
      }
      footer={<PanelHint width={width}>{footer}</PanelHint>}
    >
      {showCapacity ? (
        <Text wrap="truncate-end">
          <Text bold color={theme.monitor.fleet}>
            {capacity}
          </Text>
          {showTokens ? <Text color={theme.textMuted}>{' · ' + tokens}</Text> : null}
          {cost ? <Text color={theme.textSecondary}>{' · ' + cost}</Text> : null}
        </Text>
      ) : null}
      {showCollab ? (
        <Text
          color={
            verdict === 'reject'
              ? theme.error
              : verdict === 'needs_revision'
                ? theme.warn
                : theme.textSecondary
          }
          wrap="truncate-end"
        >
          {[collabHeader, ...collabInfo].join(' · ')}
        </Text>
      ) : null}
      {!shown.length ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          Fleet is ready · /fleet dispatch
        </Text>
      ) : null}
      {workers.map(({ e, model, activity, metrics, age, price }) => (
        <Text key={e.id} wrap="truncate-end">
          <Text bold={e.status === 'running'} color={theme.textPrimary}>
            {padDisplayEnd(fitPanelId(e.name || e.id, nameWidth), nameWidth)}
          </Text>
          {modelWidth ? (
            <Text color={theme.textMuted}>
              {'  ' + padDisplayEnd(fitPanelId(model, modelWidth), modelWidth)}
            </Text>
          ) : null}
          <Text color={e.budgetWarning ? theme.warn : STATUS[e.status].color}>
            {'  ' + padDisplayEnd(fitPanelPhrase(activity, actionWidth), actionWidth)}
          </Text>
          {metricsWidth ? (
            <Text color={theme.textMuted}>
              {'  ' + padDisplayEnd(fitPanelId(metrics, metricsWidth), metricsWidth)}
            </Text>
          ) : null}
          {ageWidth ? <Text color={theme.textMuted}>{'  ' + age.padStart(ageWidth)}</Text> : null}
          {priceWidth ? (
            <Text color={theme.textMuted}>{'  ' + price.padStart(priceWidth)}</Text>
          ) : null}
        </Text>
      ))}
      {timeline.length || collabEvents.length ? (
        <>
          {timeline.length ? (
            <Text color={theme.textMuted} bold>
              RECENT SIGNALS
            </Text>
          ) : null}
          {[...collabEvents, ...timeline].map((event, i) => {
            const age = fmtElapsed(Math.max(0, nowTick - event.at)) + ' ago';
            const space = Math.max(1, width - displayWidth(age) - 2);
            return (
              <Text key={i} wrap="truncate-end">
                <Text color={event.color || theme.textSecondary}>
                  {padDisplayEnd(fitPanelPhrase(event.text, space), space)}
                </Text>
                <Text color={theme.textMuted}>{'  ' + age}</Text>
              </Text>
            );
          })}
        </>
      ) : null}
    </MonitorShell>
  );
}
