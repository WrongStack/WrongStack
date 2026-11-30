import type { ArchitectureDecision } from '@wrongstack/core/storage';
import { ChevronDown, History } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { HueChip } from '../ui/hue-chip';
import { AdrFields } from './AdrFields';
import type { AdrClient } from './adr-model';
import { adrDateTime, adrStatusTone } from './adr-model';

type RevisionSummary = Pick<
  ArchitectureDecision,
  'revision' | 'status' | 'updatedAt' | 'contentHash' | 'proposedBy' | 'resolvedBy'
>;
interface HistoryPage {
  projectId: string;
  decisionId: string;
  records: RevisionSummary[];
  nextBeforeRevision: number | null;
}

const button =
  'inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs hover:bg-accent/60 disabled:opacity-50';

/**
 * A decision's revisions, read on demand: each is an immutable snapshot that opens read-only,
 * apart from the record under review (no review or edit action reaches a past revision).
 */
export function AdrHistory({
  record,
  client,
}: {
  record: ArchitectureDecision;
  client: AdrClient;
}) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const [records, setRecords] = useState<RevisionSummary[]>([]);
  const [next, setNext] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<ArchitectureDecision | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const epoch = useRef(0);
  const listSequence = useRef(0);
  const detailSequence = useRef(0);
  const requests = useRef(new Set<AbortController>());
  useEffect(() => {
    epoch.current++;
    setOpen(false);
    setRecords([]);
    setNext(null);
    setSnapshot(null);
    setError('');
    setLoading(false);
    setDetailLoading(false);
    return () => {
      epoch.current++;
      for (const request of requests.current) request.abort();
    };
  }, [record.id, record.projectId, record.revision, client]);
  const rpc = useCallback(
    async (args: string) => {
      const controller = new AbortController();
      requests.current.add(controller);
      try {
        return await client.run(args, controller.signal);
      } finally {
        requests.current.delete(controller);
      }
    },
    [client],
  );

  const load = async (before?: number) => {
    const generation = epoch.current;
    const sequence = ++listSequence.current;
    setLoading(true);
    setError('');
    try {
      const page = JSON.parse(
        await rpc(`history-json ${record.id}${before === undefined ? '' : ` ${before}`}`),
      ) as HistoryPage;
      if (generation !== epoch.current || sequence !== listSequence.current) return;
      if (
        page.projectId !== record.projectId ||
        page.decisionId !== record.id ||
        !Array.isArray(page.records)
      )
        throw new Error(t('activity:adr.history.mismatch'));
      setRecords((old) => (before === undefined ? page.records : [...old, ...page.records]));
      setNext(page.nextBeforeRevision);
    } catch (err) {
      if (generation === epoch.current && sequence === listSequence.current) setError(String(err));
    } finally {
      if (generation === epoch.current && sequence === listSequence.current) setLoading(false);
    }
  };
  const inspect = async (revision: number) => {
    const generation = epoch.current;
    const sequence = ++detailSequence.current;
    setSnapshot(null);
    setDetailLoading(true);
    setError('');
    try {
      const historical = JSON.parse(
        await rpc(`revision-json ${record.id} ${revision}`),
      ) as ArchitectureDecision;
      if (generation !== epoch.current || sequence !== detailSequence.current) return;
      if (
        historical.projectId !== record.projectId ||
        historical.id !== record.id ||
        historical.revision !== revision
      )
        throw new Error(t('activity:adr.history.mismatch'));
      setSnapshot(historical);
    } catch (err) {
      if (generation === epoch.current && sequence === detailSequence.current)
        setError(String(err));
    } finally {
      if (generation === epoch.current && sequence === detailSequence.current)
        setDetailLoading(false);
    }
  };
  return (
    <section className="space-y-3">
      {/* Mount the live region before the loading message: a region inserted together with
          its text is not reliably announced. */}
      <span role="status" className="sr-only">
        {loading || detailLoading ? t('activity:adr.history.loading') : ''}
      </span>
      <button
        type="button"
        className={button}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          if (!open) void load();
        }}
      >
        <History className="size-3.5" aria-hidden="true" />
        {t('activity:adr.history.title')}
        <ChevronDown
          className={`size-3.5 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="space-y-3">
          <button type="button" className={button} disabled={loading} onClick={() => void load()}>
            {t('activity:adr.history.refresh')}
          </button>
          {error && (
            <p role="alert" className="break-words text-sm text-destructive">
              {error}
            </p>
          )}
          {(loading || detailLoading) && (
            <p className="text-xs text-muted-foreground">{t('activity:adr.history.loading')}</p>
          )}
          <ol className="relative space-y-1.5 border-l border-border pl-4">
            {records.map((entry) => (
              <li key={entry.revision} className="relative">
                <span
                  className="absolute -left-[21px] top-3 size-2.5 rounded-full border-2 border-background bg-muted-foreground/60"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  className="w-full rounded-lg border border-border/70 px-3 py-2 text-left text-xs hover:bg-accent/50 aria-pressed:border-primary/50 aria-pressed:bg-primary/5"
                  aria-pressed={snapshot?.revision === entry.revision}
                  onClick={() => void inspect(entry.revision)}
                >
                  <span className="flex items-center gap-2">
                    <span className="font-semibold">
                      {t('activity:adr.history.revision', { revision: entry.revision })}
                    </span>
                    {/* The chip reads as "Revision 1 · Proposed" to assistive tech too. */}
                    <span className="sr-only"> · </span>
                    <HueChip tone={adrStatusTone(entry.status)} className="text-[11px]">
                      {t(`activity:adr.status.${entry.status}`)}
                    </HueChip>
                  </span>
                  <span className="mt-0.5 block break-words text-muted-foreground">
                    <time dateTime={entry.updatedAt} title={entry.updatedAt}>
                      {adrDateTime(entry.updatedAt, displayLocale())}
                    </time>{' '}
                    · {entry.resolvedBy ?? entry.proposedBy}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {next !== null && (
            <button
              type="button"
              className={button}
              disabled={loading}
              onClick={() => void load(next)}
            >
              {t('activity:adr.history.more')}
            </button>
          )}
          {snapshot && (
            <section
              aria-label={t('activity:adr.history.snapshot')}
              className="space-y-3 rounded-xl border border-dashed border-border bg-muted/20 p-4 text-sm"
            >
              <h4 className="font-semibold">
                {t('activity:adr.history.revision', { revision: snapshot.revision })} ·{' '}
                {snapshot.title} · {t(`activity:adr.status.${snapshot.status}`)}
              </h4>
              <p className="text-xs text-muted-foreground">{t('activity:adr.history.readonly')}</p>
              <p className="break-all font-mono text-[11px] text-muted-foreground">
                {snapshot.contentHash}
              </p>
              <AdrFields record={snapshot} compact />
              {!!snapshot.checks?.length && (
                <div>
                  <h5 className="text-xs font-semibold">{t('activity:adr.checks.title')}</h5>
                  <pre className="whitespace-pre-wrap break-words text-xs">
                    {JSON.stringify(snapshot.checks, null, 2)}
                  </pre>
                </div>
              )}
              {snapshot.supersedes && (
                <p className="break-all text-xs">
                  {t('activity:adr.fields.supersedes')}: {snapshot.supersedes}
                </p>
              )}
              {snapshot.supersededBy && (
                <p className="break-all text-xs">
                  {t('activity:adr.supersededBy')}: {snapshot.supersededBy}
                </p>
              )}
              <p className="break-words text-xs">
                {t('activity:adr.history.proposedBy')}: {snapshot.proposedBy}
              </p>
              {snapshot.resolvedBy && (
                <p className="break-words text-xs">
                  {t('activity:adr.reviewedBy')}: {snapshot.resolvedBy} ·{' '}
                  {snapshot.resolutionReason}
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </section>
  );
}
