import type { ArchitectureDecision, ArchitectureDecisionContent } from '@wrongstack/core/storage';
import { FileUp, FolderGit2, Landmark, Plus, RefreshCw, Search } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { HueChip } from '../ui/hue-chip';
import { AdrDecisionView } from './AdrDecisionView';
import { AdrDocsPanel } from './AdrDocsPanel';
import { AdrEditor } from './AdrEditor';
import type { AdrClient, AdrStatusFilter } from './adr-model';
import {
  ADR_STATUSES,
  adrCounts,
  adrDraftFrom,
  adrIsStale,
  adrLabel,
  adrStatusTone,
  emptyAdrDraft,
  filterAdrs,
} from './adr-model';
import { useAdrRegistry } from './useAdrRegistry';

/** Saves an exported decision; hosts without file downloads (a native shell) provide their own. */
export type AdrDownload = (name: string, text: string, mime: string) => void;

function browserDownload(name: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  // A native webview may start the download only after this tick: keep the URL a moment.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function shortDate(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) return '';
  try {
    return date.toLocaleDateString(displayLocale(), { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

/**
 * The project's Architecture Decision Records: the register with its pending proposals first,
 * a filter by status and by words, and one decision open beside it to read, review, revise,
 * replace or export. A proposal (new, imported or a replacement) never takes effect here; only
 * an explicit review with a written reason accepts it, and only accepted decisions guide agents.
 */
export function AdrWorkspace({
  client,
  scopeKey,
  onDownload = browserDownload,
}: {
  client: AdrClient;
  /** Identifies the project: a change discards everything shown for the previous one. */
  scopeKey: string;
  onDownload?: AdrDownload | undefined;
}) {
  const { t } = useAppTranslation();
  const registry = useAdrRegistry(client, scopeKey);
  const [form, setForm] = useState<ArchitectureDecisionContent | null>(null);
  const [editing, setEditing] = useState<ArchitectureDecision | null>(null);
  const [status, setStatus] = useState<AdrStatusFilter>('all');
  const [query, setQuery] = useState('');
  const [docs, setDocs] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setForm(null);
    setEditing(null);
    setDocs(false);
    setStatus('all');
    setQuery('');
  }, [scopeKey]);
  const { records, selected, busy } = registry;
  const counts = adrCounts(records);
  const shown = filterAdrs(records, status, query);
  const stale = adrIsStale(selected, records);

  const open = (id: string) => {
    setDocs(false);
    setForm(null);
    setEditing(null);
    void registry.show(id);
  };
  const startDraft = (
    draft: ArchitectureDecisionContent,
    revising: ArchitectureDecision | null,
  ) => {
    setDocs(false);
    setEditing(revising);
    setForm(draft);
  };
  const exportDecision = async (format: 'markdown' | 'json') => {
    if (!selected) return;
    const text = await registry.exportText(format);
    if (text === null) return;
    onDownload(
      `${selected.id}.${format === 'json' ? 'adr.json' : 'md'}`,
      text,
      format === 'json' ? 'application/json' : 'text/markdown',
    );
  };

  return (
    <section
      className="@container flex min-h-0 flex-col gap-4"
      aria-label={t('activity:adr.title')}
    >
      <header className="flex flex-wrap items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <Landmark className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-lg font-semibold">{t('activity:adr.title')}</h2>
          <p className="max-w-3xl text-xs text-muted-foreground">{t('activity:adr.description')}</p>
          {!!registry.summary?.pending && (
            <p className="mt-1 text-xs font-medium text-warning">
              {t('activity:adr.pendingCount', { count: registry.summary.pending })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || registry.loading}
            onClick={() => void registry.refresh()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t('activity:adr.refresh')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !!form}
            aria-pressed={docs}
            onClick={() => setDocs(true)}
          >
            <FolderGit2 className="size-3.5" aria-hidden="true" />
            {t('activity:adr.docs.open')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || !!form}
            onClick={() => importInput.current?.click()}
          >
            <FileUp className="size-3.5" aria-hidden="true" />
            {t('activity:adr.import')}
          </Button>
          <input
            ref={importInput}
            type="file"
            hidden
            accept="application/json,.json"
            disabled={busy || !!form}
            aria-label={t('activity:adr.importFile')}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file || busy || form) return;
              void registry.previewImport(file, t('activity:adr.importTooLarge')).then((draft) => {
                if (!draft) return;
                startDraft(draft, null);
                registry.setNotice(t('activity:adr.importPreview'));
              });
            }}
          />
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => {
              registry.close();
              registry.setNotice('');
              startDraft(emptyAdrDraft(), null);
            }}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {t('activity:adr.new')}
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-[220px] flex-1 items-center gap-2 rounded-lg border border-border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          <input
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            type="search"
            value={query}
            placeholder={t('activity:adr.search')}
            aria-label={t('activity:adr.search')}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <fieldset
          className="m-0 flex flex-wrap gap-1 border-0 p-0"
          aria-label={t('activity:adr.filter')}
        >
          {(['all', ...ADR_STATUSES] as const).map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={status === value}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors',
                status === value
                  ? 'border-primary/50 bg-primary/10 font-medium text-foreground'
                  : 'border-border text-muted-foreground hover:bg-accent/60 hover:text-foreground',
              )}
              onClick={() => setStatus(value)}
            >
              {value === 'all' ? t('activity:adr.filterAll') : t(`activity:adr.status.${value}`)}
              <span className="tabular-nums opacity-70">{counts[value]}</span>
            </button>
          ))}
        </fieldset>
      </div>

      {registry.error && (
        <p
          role="alert"
          className="break-words rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {registry.error}
        </p>
      )}
      {registry.notice && (
        <p role="status" className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
          {registry.notice}
        </p>
      )}

      <div className="grid min-h-0 gap-4 @4xl:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-2">
          <p className="px-1 text-xs text-muted-foreground">
            {t('activity:adr.count', { count: registry.total })}
          </p>
          {registry.loading && (
            <p role="status" className="px-1 text-xs">
              {t('activity:adr.loading')}
            </p>
          )}
          {!registry.loading && records.length === 0 && (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {t('activity:adr.empty')}
            </p>
          )}
          {!registry.loading && records.length > 0 && shown.length === 0 && (
            <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
              {t('activity:adr.noMatch')}
            </p>
          )}
          <ul className="space-y-1.5">
            {shown.map((record) => (
              <li key={record.id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => open(record.id)}
                  aria-pressed={selected?.id === record.id}
                  className={cn(
                    'group w-full rounded-xl border p-3 text-left transition-colors disabled:opacity-50',
                    selected?.id === record.id
                      ? 'border-primary/50 bg-primary/5'
                      : 'border-border bg-card/40 hover:border-primary/30 hover:bg-accent/40',
                  )}
                >
                  <span className="flex items-center gap-2">
                    <HueChip tone={adrStatusTone(record.status)} className="text-[11px]">
                      {t(`activity:adr.status.${record.status}`)}
                    </HueChip>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {adrLabel(record)}
                    </span>
                    <span className="ml-auto text-[11px] tabular-nums text-muted-foreground">
                      {shortDate(record.updatedAt)}
                    </span>
                  </span>
                  <span className="mt-1.5 block text-sm font-medium leading-snug">
                    {record.title}
                  </span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>r{record.revision}</span>
                    {record.scope?.slice(0, 2).map((path) => (
                      <span key={path} className="rounded bg-muted/50 px-1.5 font-mono">
                        {path}
                      </span>
                    ))}
                    {(record.scope?.length ?? 0) > 2 && (
                      <span>+{(record.scope?.length ?? 0) - 2}</span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="@container min-w-0">
          {docs && !form ? (
            <AdrDocsPanel
              key={scopeKey}
              client={client}
              onClose={() => setDocs(false)}
              onWritten={(message) => registry.setNotice(message)}
              onImported={(message) => {
                registry.setNotice(message);
                void registry.refresh();
              }}
            />
          ) : form ? (
            <AdrEditor
              draft={form}
              editing={editing}
              busy={busy}
              onChange={setForm}
              onCancel={() => {
                setForm(null);
                setEditing(null);
              }}
              onSave={() =>
                void registry.save(form, editing, t('activity:adr.proposed')).then((ok) => {
                  if (!ok) return;
                  setForm(null);
                  setEditing(null);
                })
              }
            />
          ) : selected ? (
            <AdrDecisionView
              key={`${selected.id}:${selected.revision}:${selected.contentHash}`}
              record={selected}
              records={records}
              stale={stale}
              busy={busy}
              form={!!form}
              checkReport={registry.checkReport}
              client={client}
              onOpen={open}
              onReload={() => void registry.show(selected.id)}
              onRunChecks={() => void registry.runChecks()}
              onExport={(format) => void exportDecision(format)}
              onEdit={() => {
                registry.setNotice('');
                startDraft(adrDraftFrom(selected), selected);
              }}
              onReplace={() => {
                registry.setNotice(t('activity:adr.replacementHint'));
                startDraft(adrDraftFrom(selected, true), null);
              }}
              onReview={(action, reason) =>
                void registry.review(action, reason, t('activity:adr.saved'))
              }
            />
          ) : (
            <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border p-8 text-center">
              <Landmark className="size-8 text-muted-foreground/60" aria-hidden="true" />
              <p className="text-sm font-medium">{t('activity:adr.selectHint')}</p>
              <p className="max-w-sm text-xs text-muted-foreground">
                {t('activity:adr.selectHintBody')}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
