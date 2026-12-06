import type { LoomItemKind, LoomRunSummary } from '@wrongstack/webui-protocol';
import { Plus, Workflow, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSurfaceHost } from '../host';
import { displayDecimal, displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { type EditorOpen, LoomEditor } from './LoomEditor';
import { LoomImportPane } from './LoomImportPane';
import { LoomItemPane } from './LoomItemPane';
import { LoomLibraryList } from './LoomLibraryList';
import { LoomPipelinePane } from './LoomPipelinePane';
import { LoomRunView, STATUS_CLASS, sendLoom } from './LoomRunView';
import { LoomTriggersPane } from './LoomTriggersPane';
import { useLoomStore } from './loom-store';

type Tab = 'runs' | 'pipelines' | 'library' | 'triggers' | 'approvals';
type Selection =
  | { kind: 'run'; id: string }
  | { kind: 'pipeline'; ref: string }
  | { kind: 'edit'; open: EditorOpen }
  | { kind: 'item'; itemKind: LoomItemKind; ref: string }
  | { kind: 'import' }
  | null;
const TABS: Tab[] = ['runs', 'pipelines', 'library', 'triggers', 'approvals'];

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
  const [tab, setTab] = useState<Tab>('runs');
  const [selection, setSelection] = useState<Selection>(null);
  const [newId, setNewId] = useState('');
  const [runQuery, setRunQuery] = useState('');
  const [runStatus, setRunStatus] = useState('all');

  useEffect(() => {
    if (connected) sendLoom('loom.state.get');
  }, [connected]);

  // A run started here opens as soon as the server names it.
  useEffect(() => {
    if (!lastStarted) return;
    setTab('runs');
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

  const runRow = (run: LoomRunSummary) => (
    <button
      key={run.runId}
      type="button"
      onClick={() => setSelection({ kind: 'run', id: run.runId })}
      className={cn(
        'flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-accent/60',
        selectedRunId === run.runId && 'bg-accent',
      )}
    >
      <span className="flex items-center gap-1.5">
        <span className="truncate font-medium text-sm">{run.pipelineId}</span>
        {run.live ? <span className="h-1.5 w-1.5 rounded-full bg-info" /> : null}
        <span className={cn('ml-auto rounded px-1.5 text-[10px]', STATUS_CLASS[run.status])}>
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
    <div className={cn('flex h-full min-h-0 gap-3 p-3', className)} data-testid="loom-surface">
      <nav className="flex w-64 shrink-0 flex-col gap-2 overflow-hidden">
        <div className="flex items-center gap-2">
          <Workflow className="h-4 w-4 text-primary" />
          <span className="font-semibold">{t('loom.title')}</span>
        </div>
        <div className="flex flex-wrap gap-1 text-xs" role="tablist">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => {
                setTab(id);
                if (id === 'triggers') setSelection(null);
              }}
              className={cn(
                'rounded-md px-2 py-1',
                tab === id ? 'bg-primary text-primary-foreground' : 'hover:bg-accent',
              )}
            >
              {t(`loom.tab.${id}`)}
              {id === 'approvals' && approvals.length ? ` (${approvals.length})` : ''}
            </button>
          ))}
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {tab === 'runs' ? (
            <>
              <div className="mb-1 flex flex-col gap-1 px-1">
                <input
                  className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                  placeholder={t('loom.runs.filter')}
                  value={runQuery}
                  onChange={(e) => setRunQuery(e.target.value)}
                />
                <select
                  className="h-7 rounded-md border border-input bg-background px-1 text-[11px]"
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
              {topRuns.length ? (
                topRuns.map(runRow)
              ) : (
                <p className="px-2 text-muted-foreground text-xs">
                  {hasRuns ? t('loom.empty.filtered') : t('loom.empty.runs')}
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
          {tab === 'pipelines'
            ? (state?.library ?? [])
                .filter((entry) => entry.kind === 'pipeline')
                .map((entry) => (
                  <button
                    key={entry.ref}
                    type="button"
                    onClick={() => setSelection({ kind: 'pipeline', ref: entry.ref })}
                    className={cn(
                      'flex w-full flex-col rounded-md px-2 py-1.5 text-left hover:bg-accent/60',
                      selectedRef === entry.ref && 'bg-accent',
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm">
                      <span className="truncate font-medium">{entry.title ?? entry.id}</span>
                      <span className="ml-auto text-[10px] text-muted-foreground">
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
              onPick={(itemKind, ref) => setSelection({ kind: 'item', itemKind, ref })}
              onImport={() => setSelection({ kind: 'import' })}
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
                    onClick={() => setSelection({ kind: 'run', id: a.runId })}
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
                        onClick={() => sendLoom('loom.run.approve', { runId: a.runId, choice })}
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
        </div>
      </nav>

      <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
        {state && !state.available ? (
          <div className="rounded-lg border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
            {state.unavailableReason ?? t('loom.unavailable')}
          </div>
        ) : null}
        {notices.map((n) => (
          <div
            key={n.id}
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm"
          >
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{n.text}</span>
            <button type="button" onClick={() => dismiss(n.id)} aria-label={t('loom.dismiss')}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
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
              key={'ref' in selection.open ? selection.open.ref : `new:${selection.open.create.id}`}
              open={selection.open}
              available={available}
              onClose={() => setSelection(null)}
              onRun={(ref) => setSelection({ kind: 'pipeline', ref })}
              onOpen={(open) => setSelection({ kind: 'edit', open })}
            />
          ) : openRun ? (
            <LoomRunView
              snapshot={openRun.snapshot}
              view={openRun.view}
              live={summary?.live ?? openRun.snapshot.run.live}
              available={available}
              onOpenRun={(runId) => {
                setTab('runs');
                setSelection({ kind: 'run', id: runId });
              }}
            />
          ) : openPipeline ? (
            <LoomPipelinePane
              pipeline={openPipeline}
              available={available}
              trusted={libraryEntry?.trusted !== false}
              onEdit={() => setSelection({ kind: 'edit', open: { ref: openPipeline.ref } })}
            />
          ) : (
            <div className="flex h-full items-center justify-center text-muted-foreground text-sm">
              {state ? t('loom.empty.pick') : t('loom.loading')}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
