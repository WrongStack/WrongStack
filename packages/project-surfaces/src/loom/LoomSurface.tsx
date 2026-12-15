import type { LoomItemKind, LoomRunSummary } from '@wrongstack/webui-protocol';
import { ArrowLeft, Plus, Workflow, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSurfaceHost } from '../host';
import { displayDecimal, displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { type EditorOpen, LoomEditor } from './LoomEditor';
import { LoomImportPane } from './LoomImportPane';
import { LoomItemPane } from './LoomItemPane';
import { LoomLibraryList } from './LoomLibraryList';
import { LoomPipelinePane } from './LoomPipelinePane';
import { LoomRunView, STATUS_CLASS, sendLoom } from './LoomRunView';
import { LoomTriggersPane } from './LoomTriggersPane';
import { useLoomStore } from './loom-store';

type Tab = 'run' | 'results' | 'pipelines' | 'library' | 'triggers' | 'approvals';
type Selection =
  | { kind: 'run'; id: string }
  | { kind: 'pipeline'; ref: string }
  | { kind: 'edit'; open: EditorOpen }
  | { kind: 'item'; itemKind: LoomItemKind; ref: string }
  | { kind: 'import' }
  | null;
const TABS: Tab[] = ['run', 'results', 'pipelines', 'library', 'triggers', 'approvals'];

const NEW_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

function when(iso: string): string {
  const at = Date.parse(iso);
  return Number.isFinite(at) ? new Date(at).toLocaleString(displayLocale()) : '';
}

/**
 * Loom pipelines for a project: runs (live graph, approve, pause, cancel,
 * retry), the library with a start form, and the approvals waiting. Shared by
 * the WebUI and the desktop; each feeds frames with `applyLoomFrame`.
 */
export function LoomSurface({ className }: { className?: string | undefined }) {
  const { t } = useAppTranslation('activity');
  const host = useSurfaceHost();
  const connected = host.useConnected();
  const state = useLoomStore((s) => s.state);
  const runs = useLoomStore((s) => s.runs);
  const pipelines = useLoomStore((s) => s.pipelines);
  const notices = useLoomStore((s) => s.notices);
  const lastStarted = useLoomStore((s) => s.lastStarted);
  const dismiss = useLoomStore((s) => s.dismiss);
  const [tab, setTab] = useState<Tab>('run');
  const [selection, setSelection] = useState<Selection>(null);
  const [newId, setNewId] = useState('');
  const [runQuery, setRunQuery] = useState('');
  const [runStatus, setRunStatus] = useState('all');
  const backRef = useRef<HTMLButtonElement>(null);
  const activeTabRef = useRef<HTMLButtonElement>(null);
  const selectionTrigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const hasDetail = selection !== null;

  useLayoutEffect(() => {
    if (hasDetail) {
      const back = backRef.current;
      if (back?.getClientRects().length) back.focus();
    } else if (wasOpen.current) {
      const trigger = selectionTrigger.current;
      if (trigger?.getClientRects().length) trigger.focus();
      else activeTabRef.current?.focus();
      selectionTrigger.current = null;
    }
    wasOpen.current = hasDetail;
  }, [hasDetail, tab]);

  useEffect(() => {
    if (connected) sendLoom('loom.state.get');
  }, [connected]);

  // A run started here opens as soon as the server names it.
  useEffect(() => {
    if (!lastStarted) return;
    // The launcher belongs to Run, not the list to which Back now returns.
    selectionTrigger.current = null;
    setTab('results');
    setRunQuery('');
    setRunStatus('all');
    setSelection({ kind: 'run', id: lastStarted });
    useLoomStore.setState({ lastStarted: null });
  }, [lastStarted]);

  const selectedRunId = selection?.kind === 'run' ? selection.id : null;
  const summary = state?.runs.find((r) => r.runId === selectedRunId);
  // (Re)load the open run's journal when it is opened and whenever its status moves,
  // so lines written while nobody watched are not missing from the view. A run just
  // started is asked for once the server lists it: before that its process may not
  // have written it yet.
  const listed = summary !== undefined;
  useEffect(() => {
    if (selectedRunId && connected && listed) {
      sendLoom('loom.run.get', { runId: selectedRunId });
    }
  }, [selectedRunId, connected, listed, summary?.status, summary?.live]);
  const selectedRef = selection?.kind === 'pipeline' ? selection.ref : null;
  useEffect(() => {
    if (selectedRef && connected) sendLoom('loom.pipeline.get', { ref: selectedRef });
  }, [selectedRef, connected]);

  const topRuns = useMemo(() => {
    const q = runQuery.trim().toLowerCase();
    return (state?.runs ?? []).filter(
      (r) =>
        !r.parentRunId &&
        (runStatus === 'all' || r.status === runStatus) &&
        (!q ||
          [r.runId, r.pipelineId, r.trigger.kind, r.trigger.detail]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))),
    );
  }, [state, runQuery, runStatus]);
  const hasRuns = (state?.runs ?? []).some((r) => !r.parentRunId);
  const approvals = state?.approvals ?? [];
  const available = state?.available ?? false;
  const openRun = selectedRunId ? runs[selectedRunId] : undefined;
  const openPipeline = selectedRef
    ? Object.values(pipelines).find(
        (p) => p.ref === selectedRef || p.ref.endsWith(`:${selectedRef}`),
      )
    : undefined;
  const libraryEntry = state?.library.find((l) => l.ref === selectedRef);
  const savedPipelines = (state?.library ?? []).filter((entry) => entry.kind === 'pipeline');

  const runRow = (run: LoomRunSummary) => (
    <button
      key={run.runId}
      type="button"
      onClick={(event) => {
        selectionTrigger.current = event.currentTarget;
        setSelection({ kind: 'run', id: run.runId });
      }}
      aria-pressed={selectedRunId === run.runId}
      className={cn(
        'flex w-full min-w-0 flex-col gap-1 rounded-md px-2 py-2 text-left hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11',
        selectedRunId === run.runId && 'bg-accent',
      )}
    >
      <span className="flex w-full min-w-0 items-start gap-1.5">
        <span className="min-w-0 flex-1 wrap-anywhere text-sm font-medium">{run.pipelineId}</span>
        {run.live ? <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-info" /> : null}
        <span className={cn('shrink-0 rounded px-1.5 text-[10px]', STATUS_CLASS[run.status])}>
          {t(`loom.status.${run.status}`)}
        </span>
      </span>
      <span className="text-muted-foreground text-[11px]">
        {when(run.createdAt)} · {run.trigger.kind}
        {run.costUsd ? ` · $${displayDecimal(run.costUsd, 4)}` : ''}
      </span>
    </button>
  );

  return (
    <div
      className={cn('@container flex h-full min-h-0 min-w-0 flex-col gap-2 p-3', className)}
      data-testid="loom-surface"
    >
      {state && !state.available && (
        <div
          role="status"
          className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 wrap-anywhere text-sm"
        >
          {state.unavailableReason ?? t('loom.unavailable')}
        </div>
      )}
      {notices.map((n) => (
        <div
          key={n.id}
          className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
        >
          <span
            role={n.kind === 'error' ? 'alert' : 'status'}
            className="min-w-0 flex-1 wrap-anywhere whitespace-pre-wrap"
          >
            {n.text}
          </span>
          <button
            type="button"
            onClick={() => dismiss(n.id)}
            aria-label={t('loom.dismiss')}
            className="shrink-0 rounded px-1 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 @3xl:flex-row">
        <Tabs
          value={tab}
          onValueChange={(value) => {
            const next = TABS.find((id) => id === value);
            if (!next) return;
            if (next !== tab) {
              selectionTrigger.current = null;
              setTab(next);
              setSelection(null);
            }
          }}
          className={cn(
            'min-h-0 min-w-0 flex-col gap-2 @3xl:w-64 @3xl:flex-none',
            hasDetail ? 'hidden @3xl:flex' : 'flex',
            tab !== 'triggers' && 'flex-1',
          )}
        >
          <div className="flex items-center gap-2">
            <Workflow className="h-4 w-4 text-primary" />
            <span className="font-semibold">{t('loom.title')}</span>
          </div>
          <TabsList
            aria-label={t('loom.title')}
            className="min-h-0 shrink-0 flex-wrap self-start overflow-visible rounded-lg bg-muted/40"
          >
            {TABS.map((id) => (
              <TabsTrigger
                key={id}
                ref={id === tab ? activeTabRef : undefined}
                value={id}
                className="rounded-md px-2 py-1 text-xs pointer-coarse:min-h-11"
              >
                {id === 'run'
                  ? t('loom.start.run', { defaultValue: 'Run' })
                  : id === 'results'
                    ? t('common:loom.results', { defaultValue: 'Results' })
                    : t(`loom.tab.${id}`)}
                {id === 'approvals' && approvals.length ? ` (${approvals.length})` : ''}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent
            value={tab}
            className={cn(
              'mt-0 min-h-0 overflow-y-auto overscroll-contain',
              tab !== 'triggers' && 'flex-1',
            )}
          >
            {tab === 'results' ? (
              <>
                <div className="mb-1 flex flex-col gap-1 px-1">
                  <input
                    className="h-8 min-w-0 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
                    placeholder={t('loom.runs.filter')}
                    aria-label={t('loom.runs.filter')}
                    value={runQuery}
                    onChange={(e) => setRunQuery(e.target.value)}
                  />
                  <select
                    className="h-8 min-w-0 rounded-md border border-input bg-background px-2 text-xs focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
                    value={runStatus}
                    aria-label={t('loom.runs.status')}
                    onChange={(e) => setRunStatus(e.target.value)}
                  >
                    <option value="all">{t('loom.runs.allStatuses')}</option>
                    {(
                      [
                        'running',
                        'waiting',
                        'success',
                        'failure',
                        'cancelled',
                        'interrupted',
                      ] as const
                    ).map((status) => (
                      <option key={status} value={status}>
                        {t(`loom.status.${status}`)}
                      </option>
                    ))}
                  </select>
                </div>
                {!state ? (
                  <p role="status" className="px-2 text-xs text-muted-foreground">
                    {t('loom.loading')}
                  </p>
                ) : topRuns.length ? (
                  topRuns.map(runRow)
                ) : (
                  <p className="px-2 text-muted-foreground text-xs">
                    {hasRuns ? t('loom.empty.filtered') : t('common:loom.noResults')}
                  </p>
                )}
              </>
            ) : null}
            {tab === 'pipelines' ? (
              <form
                className="mb-2 flex gap-1 px-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!NEW_ID.test(newId)) return;
                  setSelection({ kind: 'edit', open: { create: { tier: 'user', id: newId } } });
                  setNewId('');
                }}
              >
                <input
                  className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 font-mono text-xs"
                  placeholder={t('loom.editor.newId')}
                  value={newId}
                  onChange={(e) => setNewId(e.target.value.trim().toLowerCase())}
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-md border border-border px-2 text-xs hover:bg-accent disabled:opacity-50"
                  disabled={!available || !NEW_ID.test(newId)}
                >
                  <Plus className="h-3 w-3" />
                  {t('loom.editor.new')}
                </button>
              </form>
            ) : null}
            {tab === 'run' && (
              <p className="px-2 py-2 text-muted-foreground text-xs" role="status">
                {!state
                  ? t('loom.loading')
                  : t(
                      savedPipelines.length
                        ? 'common:loom.choosePipeline'
                        : 'common:loom.noPipelines',
                    )}
              </p>
            )}
            {tab === 'pipelines' || tab === 'run'
              ? savedPipelines.map((entry) => (
                  <button
                    key={entry.ref}
                    type="button"
                    onClick={(event) => {
                      selectionTrigger.current = event.currentTarget;
                      setSelection({ kind: 'pipeline', ref: entry.ref });
                    }}
                    aria-pressed={selectedRef === entry.ref}
                    className={cn(
                      'flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-accent/60',
                      selectedRef === entry.ref && 'bg-accent',
                    )}
                  >
                    <span className="flex w-full min-w-0 items-start gap-1.5 text-sm">
                      <span className="min-w-0 flex-1 wrap-anywhere font-medium">
                        {entry.title ?? entry.id}
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {entry.tier}
                      </span>
                    </span>
                    {entry.description ? (
                      <span className="truncate text-muted-foreground text-[11px]">
                        {entry.description}
                      </span>
                    ) : null}
                  </button>
                ))
              : null}
            {tab === 'library' ? (
              <LoomLibraryList
                library={state?.library ?? []}
                selected={selection?.kind === 'item' ? selection.ref : null}
                onPick={(itemKind, ref, trigger) => {
                  selectionTrigger.current = trigger;
                  setSelection({ kind: 'item', itemKind, ref });
                }}
                onImport={(trigger) => {
                  selectionTrigger.current = trigger;
                  setSelection({ kind: 'import' });
                }}
              />
            ) : null}
            {tab === 'triggers' ? (
              <p className="px-2 text-muted-foreground text-xs">{t('loom.triggers.side')}</p>
            ) : null}
            {tab === 'approvals' ? (
              approvals.length ? (
                approvals.map((a) => (
                  <div
                    key={`${a.runId}:${a.node}`}
                    className="flex flex-col gap-1 rounded-md px-2 py-1.5"
                  >
                    <button
                      type="button"
                      className="text-left font-medium text-sm hover:underline"
                      onClick={(event) => {
                        selectionTrigger.current = event.currentTarget;
                        setSelection({ kind: 'run', id: a.runId });
                      }}
                    >
                      {a.message}
                    </button>
                    <span className="text-muted-foreground text-[11px]">
                      {a.pipelineId} / {a.node}
                    </span>
                    {a.expiresAt ? (
                      <span className="text-muted-foreground text-[11px]">
                        {t('loom.run.expiresAt', { at: when(a.expiresAt) })}
                      </span>
                    ) : null}
                    <div className="flex flex-wrap gap-1">
                      {a.options.map((choice) => (
                        <button
                          key={choice}
                          type="button"
                          disabled={!available}
                          className="rounded border border-border px-2 py-0.5 text-xs hover:bg-accent disabled:opacity-50"
                          onClick={() =>
                            sendLoom('loom.run.approve', {
                              runId: a.runId,
                              choice,
                              approvalSeq: a.seq,
                            })
                          }
                        >
                          {choice}
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              ) : (
                <p className="px-2 text-muted-foreground text-xs">{t('loom.empty.approvals')}</p>
              )
            ) : null}
          </TabsContent>
        </Tabs>
        <main
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col gap-2 @3xl:flex',
            hasDetail || tab === 'triggers' ? 'flex' : 'hidden',
          )}
        >
          {hasDetail && (
            <Button
              ref={backRef}
              size="sm"
              variant="ghost"
              onClick={() => setSelection(null)}
              className="shrink-0 self-start pointer-coarse:min-h-11 @3xl:hidden"
            >
              <ArrowLeft className="size-4" />
              {t('common:action.back')}
            </Button>
          )}
          <div className="min-h-0 flex-1">
            {tab === 'triggers' && !selection ? (
              <LoomTriggersPane available={available} />
            ) : selection?.kind === 'import' ? (
              <LoomImportPane available={available} onClose={() => setSelection(null)} />
            ) : selection?.kind === 'item' ? (
              <LoomItemPane
                key={`${selection.itemKind}:${selection.ref}`}
                kind={selection.itemKind}
                itemRef={selection.ref}
                available={available}
                onClose={() => setSelection(null)}
                onOpen={(next) =>
                  setSelection(
                    'edit' in next
                      ? { kind: 'edit', open: next.edit }
                      : { kind: 'item', itemKind: next.kind, ref: next.ref },
                  )
                }
              />
            ) : selection?.kind === 'edit' ? (
              <LoomEditor
                key={
                  'ref' in selection.open ? selection.open.ref : `new:${selection.open.create.id}`
                }
                open={selection.open}
                available={available}
                onClose={() => setSelection(null)}
                onRun={(ref) => {
                  setTab('run');
                  setSelection({ kind: 'pipeline', ref });
                }}
                onOpen={(open) => setSelection({ kind: 'edit', open })}
              />
            ) : openRun ? (
              <LoomRunView
                key={openRun.snapshot.run.runId}
                snapshot={openRun.snapshot}
                view={openRun.view}
                live={summary?.live ?? openRun.snapshot.run.live}
                available={available}
                onOpenRun={(runId) => {
                  setTab('results');
                  setSelection({ kind: 'run', id: runId });
                }}
              />
            ) : openPipeline ? (
              <LoomPipelinePane
                key={`${tab}:${openPipeline.ref}`}
                showRun={tab === 'run'}
                onRun={() => {
                  selectionTrigger.current = null;
                  setTab('run');
                }}
                pipeline={openPipeline}
                available={available && connected}
                trusted={libraryEntry?.trusted !== false}
                onEdit={() => {
                  setTab('pipelines');
                  setSelection({ kind: 'edit', open: { ref: openPipeline.ref } });
                }}
              />
            ) : (
              <div
                role="status"
                className="flex h-full items-center justify-center text-muted-foreground text-sm"
              >
                {hasDetail || !state
                  ? t('loom.loading')
                  : tab === 'results'
                    ? hasRuns && t('common:loom.chooseResult')
                    : tab !== 'run' && t('loom.empty.pick')}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
