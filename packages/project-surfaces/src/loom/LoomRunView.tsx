import {
  applyLoomEvent,
  emptyLoomRunView,
  type LoomProgressLine,
  type LoomRunSnapshot,
  type LoomRunStatus,
  type LoomRunView as View,
} from '@wrongstack/webui-protocol';
import { Ban, FastForward, Pause, Play, RotateCcw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { surfaceClient } from '../host';
import { displayDecimal, displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { LoomGraph } from './LoomGraph';
import { LoomStepRoutes } from './LoomStepRoutes';

export const STATUS_CLASS: Record<LoomRunStatus, string> = {
  running: 'bg-info/15 text-info',
  waiting: 'bg-warning/15 text-warning',
  success: 'bg-success/15 text-success',
  failure: 'bg-destructive/15 text-destructive',
  cancelled: 'bg-muted text-muted-foreground',
  interrupted: 'bg-warning/25 text-warning',
};

export function sendLoom(type: string, payload: Record<string, unknown> = {}): void {
  surfaceClient().send?.({ type, payload });
}

function pretty(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ProgressLines({ lines }: { lines: LoomProgressLine[] }) {
  return (
    <ul
      className="flex max-h-64 flex-col gap-0.5 overflow-auto rounded bg-muted/40 p-2 font-mono text-[11px]"
      data-testid="loom-progress"
    >
      {lines.map((line, index) => (
        <li key={`${line.seq}:${index}`} className="flex gap-1.5">
          <span
            className={cn(
              'shrink-0',
              line.kind === 'tool'
                ? 'text-info'
                : line.kind === 'tool_result' && line.ok === false
                  ? 'text-destructive'
                  : 'text-muted-foreground',
            )}
          >
            {line.kind === 'tool'
              ? (line.name ?? 'tool')
              : line.kind === 'tool_result'
                ? line.ok === false
                  ? '✕'
                  : '✓'
                : line.kind === 'result'
                  ? '■'
                  : '·'}
          </span>
          <span className="min-w-0 wrap-anywhere whitespace-pre-wrap">{line.text}</span>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  snapshot: LoomRunSnapshot;
  view: View;
  /** Whether a process holds the run (from the latest state frame). */
  live: boolean;
  available: boolean;
  /** Open a child run (pipeline/map nodes) in the same view. */
  onOpenRun?: ((runId: string) => void) | undefined;
}

export function LoomRunView({ snapshot, view: liveView, live, available, onOpenRun }: Props) {
  const { t } = useAppTranslation('activity');
  const [selected, setSelected] = useState<string | null>(null);
  // The timeline: null follows the run; a seq replays the journal up to that line.
  const [at, setAt] = useState<number | null>(null);
  const [skipValue, setSkipValue] = useState('');
  const [skipError, setSkipError] = useState<string | null>(null);
  const runId = snapshot.run.runId;
  const events = snapshot.events;
  const progress = snapshot.progress ?? [];
  const nodeProgress = selected ? progress.filter((line) => line.node === selected) : [];
  const first = events[0]?.seq ?? 0;
  const last = events.at(-1)?.seq ?? 0;
  const replaying = at !== null && at < last;
  const view = useMemo(() => {
    if (!replaying) return liveView;
    let folded = emptyLoomRunView(snapshot.graph);
    for (const event of events) {
      if (event.seq > (at as number)) break;
      folded = applyLoomEvent(folded, event);
    }
    return folded;
  }, [replaying, liveView, snapshot.graph, events, at]);
  const waiting = view.waiting;
  const status = liveView.status;
  const latestOutcome = events.findLast(
    (event) =>
      (!replaying || event.seq <= (at ?? last)) &&
      ['run.finished', 'run.retried', 'run.skipped', 'run.resumed'].includes(event.type),
  );
  const output = latestOutcome?.type === 'run.finished' ? latestOutcome['output'] : undefined;
  const step = snapshot.graph.nodes.find((def) => def.id === selected);
  const node = selected ? view.nodes[selected] : undefined;
  const canResume = available && !live && (status === 'interrupted' || status === 'running');
  const canPause = live && (status === 'running' || status === 'waiting');
  const canCancel = status === 'running' || status === 'waiting' || status === 'interrupted';
  const canRetry = available && (status === 'failure' || status === 'cancelled');
  const recent = (replaying ? events.filter((e) => e.seq <= (at as number)) : events)
    .slice(-12)
    .reverse();
  const skip = () => {
    let value: unknown = null;
    if (skipValue.trim()) {
      try {
        value = JSON.parse(skipValue);
      } catch {
        setSkipError(t('loom.editor.badJson'));
        return;
      }
    }
    setSkipError(null);
    sendLoom('loom.run.skip', { runId, node: selected, value });
  };

  return (
    <div
      className="@container flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain"
      data-testid="loom-run-view"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="min-w-0 wrap-anywhere text-base font-semibold">{snapshot.run.pipelineId}</h2>
        <span className="min-w-0 wrap-anywhere font-mono text-xs text-muted-foreground">
          {runId}
        </span>
        <span className={cn('rounded px-2 py-0.5 font-medium text-xs', STATUS_CLASS[status])}>
          {t(`loom.status.${status}`)}
        </span>
        {live ? <span className="text-muted-foreground text-xs">{t('loom.run.live')}</span> : null}
        <span className="text-muted-foreground text-xs">${displayDecimal(view.costUsd, 4)}</span>
        <div className="ml-auto flex min-w-0 flex-wrap gap-1.5">
          {canResume ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => sendLoom('loom.run.resume', { runId })}
            >
              <Play className="h-3.5 w-3.5" />
              {t('loom.run.resume')}
            </Button>
          ) : null}
          {canPause ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => sendLoom('loom.run.pause', { runId })}
            >
              <Pause className="h-3.5 w-3.5" />
              {t('loom.run.pause')}
            </Button>
          ) : null}
          {canRetry ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                sendLoom('loom.run.retry', selected ? { runId, node: selected } : { runId })
              }
            >
              <RotateCcw className="h-3.5 w-3.5" />
              {selected ? t('loom.run.retryFrom', { node: selected }) : t('loom.run.retry')}
            </Button>
          ) : null}
          {canCancel ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => sendLoom('loom.run.cancel', { runId })}
            >
              <Ban className="h-3.5 w-3.5" />
              {t('loom.run.cancel')}
            </Button>
          ) : null}
        </div>
      </div>

      {events.length > 1 ? (
        <div
          className="flex min-w-0 flex-wrap items-center gap-2 text-xs"
          data-testid="loom-timeline"
        >
          <span className="shrink-0 text-muted-foreground">{t('loom.timeline.label')}</span>
          <input
            type="range"
            className="min-w-0 flex-1 basis-20"
            min={first}
            max={last}
            value={at ?? last}
            aria-label={t('loom.timeline.label')}
            onChange={(e) => {
              const seq = Number(e.target.value);
              setAt(seq >= last ? null : seq);
            }}
          />
          <span className="w-24 shrink-0 font-mono text-muted-foreground">
            {replaying ? t('loom.timeline.at', { seq: at, last }) : t('loom.timeline.live')}
          </span>
          {replaying ? (
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setAt(null)}
            >
              {t('loom.timeline.follow')}
            </button>
          ) : null}
          {snapshot.truncated ? (
            <span className="text-warning">{t('loom.timeline.truncated')}</span>
          ) : null}
        </div>
      ) : null}

      {!replaying && waiting ? (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border border-warning/50 bg-warning/10 px-3 py-2"
          data-testid="loom-approval"
        >
          <span className="font-medium text-sm">{waiting.message}</span>
          <span className="text-muted-foreground text-xs">({waiting.node})</span>
          {waiting.expiresAt ? (
            <span className="text-muted-foreground text-xs">
              {t('loom.run.expiresAt', {
                at: new Date(waiting.expiresAt).toLocaleString(displayLocale()),
              })}
            </span>
          ) : null}
          <div className="ml-auto flex gap-1.5">
            {waiting.options.map((choice) => (
              <Button
                key={choice}
                size="sm"
                disabled={!available}
                onClick={() =>
                  sendLoom('loom.run.approve', { runId, choice, approvalSeq: waiting.seq })
                }
              >
                {choice}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {!replaying && view.error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 wrap-anywhere text-sm text-destructive"
        >
          {view.error.kind}: {view.error.message}
        </div>
      ) : null}

      {output !== undefined && (
        <section className="min-w-0 shrink-0 space-y-2 border border-border/60 p-3">
          <h3 className="font-semibold text-sm">{t('common:loom.output')}</h3>
          <pre className="max-h-64 overflow-auto bg-muted/60 p-2 wrap-anywhere whitespace-pre-wrap font-mono text-xs">
            {pretty(output)}
          </pre>
        </section>
      )}

      <div className="grid min-w-0 flex-1 auto-rows-max grid-cols-[minmax(0,1fr)] gap-3 @3xl:min-h-0 @3xl:auto-rows-fr @3xl:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="min-h-64 overflow-hidden rounded-lg border border-border/60 @3xl:min-h-80">
          <LoomGraph
            graph={snapshot.graph}
            view={view}
            selected={selected}
            onSelect={(id) => {
              if (id === selected) return;
              setSelected(id);
              setSkipValue('');
              setSkipError(null);
            }}
          />
        </div>
        <aside className="flex min-h-0 min-w-0 flex-col gap-2 rounded-lg border border-border/60 p-3 wrap-anywhere text-sm @3xl:overflow-auto">
          {selected && node ? (
            <>
              <div className="space-y-0.5">
                <h3 className="font-semibold">{step?.description || selected}</h3>
                {step?.description && step.description !== selected ? (
                  <p className="font-mono text-muted-foreground text-xs">{selected}</p>
                ) : null}
                <span className="text-muted-foreground text-xs">
                  {step ? `${t(`loom.nodeType.${step.type}`, { defaultValue: step.type })} · ` : ''}
                  {t(`loom.node.${node.state}`)} · {t('loom.node.attempt', { n: node.attempt })}
                </span>
              </div>
              {node.costUsd !== undefined || node.elapsedMs !== undefined ? (
                <div className="text-muted-foreground text-xs">
                  {node.costUsd !== undefined ? `$${displayDecimal(node.costUsd, 4)} ` : ''}
                  {node.elapsedMs !== undefined
                    ? `${displayDecimal(node.elapsedMs / 1000, 1)} s`
                    : ''}
                </div>
              ) : null}
              {node.inputTokens !== undefined ||
              node.outputTokens !== undefined ||
              node.iterations !== undefined ? (
                <div className="text-muted-foreground text-xs">
                  {node.inputTokens !== undefined || node.outputTokens !== undefined
                    ? t('loom.run.tokens', {
                        input: node.inputTokens ?? 0,
                        output: node.outputTokens ?? 0,
                      })
                    : ''}
                  {node.iterations !== undefined
                    ? ` · ${t('loom.run.iterations', { count: node.iterations })}`
                    : ''}
                </div>
              ) : null}
              {node.sessionId ? (
                <div className="flex items-center gap-1.5 text-muted-foreground text-xs">
                  <span>{t('loom.run.session')}</span>
                  <code className="truncate rounded bg-muted/60 px-1 font-mono text-[10px]">
                    {node.sessionId}
                  </code>
                </div>
              ) : null}
              {node.children && Object.keys(node.children).length > 0 ? (
                <div className="flex flex-col gap-1 text-xs" data-testid="loom-child-runs">
                  <span className="font-medium">{t('loom.run.children')}</span>
                  <div className="flex flex-wrap gap-1">
                    {Object.entries(node.children).map(([index, childRunId]) => (
                      <button
                        key={childRunId}
                        type="button"
                        className="rounded border border-border px-2 py-0.5 text-left font-mono text-[10px] hover:bg-accent"
                        onClick={() => onOpenRun?.(childRunId)}
                        title={t('loom.run.openChild', { id: childRunId })}
                      >
                        {t('loom.run.childIndex', { index })} · {childRunId.slice(-6)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              {node.error ? (
                <div className="text-destructive text-xs">
                  {node.error.kind}: {node.error.message}
                </div>
              ) : null}
              {canRetry && !replaying && (node.state === 'failed' || node.state === 'pending') ? (
                <details
                  className="rounded-md border border-border/60 p-2 text-xs"
                  data-testid="loom-skip"
                >
                  <summary className="cursor-pointer">{t('loom.skip.title')}</summary>
                  <p className="mt-1 text-muted-foreground">{t('loom.skip.hint')}</p>
                  <textarea
                    className="mt-1 min-h-[60px] w-full rounded-md border border-input bg-background p-1 font-mono text-[11px]"
                    placeholder='{"verdict": "pass"}'
                    value={skipValue}
                    onChange={(e) => setSkipValue(e.target.value)}
                  />
                  {skipError ? <p className="text-destructive">{skipError}</p> : null}
                  <Button size="sm" variant="outline" className="mt-1" onClick={skip}>
                    <FastForward className="h-3.5 w-3.5" />
                    {t('loom.skip.run')}
                  </Button>
                </details>
              ) : null}
              {!replaying && nodeProgress.length ? (
                <div className="flex flex-col gap-1" aria-live="polite">
                  <span className="font-medium text-xs">{t('loom.run.progress')}</span>
                  <ProgressLines lines={nodeProgress.slice(-80)} />
                </div>
              ) : null}
              {node.output !== undefined ? (
                <pre className="max-h-[50vh] overflow-auto rounded bg-muted/60 p-2 wrap-anywhere whitespace-pre-wrap font-mono text-[11px]">
                  {pretty(node.output)}
                </pre>
              ) : (
                <p className="text-muted-foreground text-xs">{t('loom.node.noOutput')}</p>
              )}
              <LoomStepRoutes graph={snapshot.graph} id={selected} edgesTaken={view.edgesTaken} />
            </>
          ) : (
            <>
              <p className="text-muted-foreground text-xs">{t('loom.node.pick')}</p>
              {!replaying && progress.length ? (
                <div className="flex flex-col gap-1" aria-live="polite">
                  <span className="font-medium text-xs">{t('loom.run.progress')}</span>
                  <ProgressLines lines={progress.slice(-8)} />
                </div>
              ) : null}
              <ul className="flex flex-col gap-1 font-mono text-[11px]">
                {recent.map((event) => (
                  <li key={event.seq} className="truncate">
                    <span className="text-muted-foreground">{event.seq}</span> {event.type}
                    {typeof event['node'] === 'string' ? ` ${event['node']}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
