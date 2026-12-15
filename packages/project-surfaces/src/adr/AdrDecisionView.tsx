import type {
  ArchitectureDecision,
  ArchitectureDecisionCompliance,
} from '@wrongstack/core/storage';
import {
  ArrowDown,
  FileDown,
  FileJson,
  GitBranchPlus,
  PencilLine,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { HueChip } from '../ui/hue-chip';
import { AdrFields } from './AdrFields';
import { AdrHistory } from './AdrHistory';
import type { AdrClient, AdrSummary } from './adr-model';
import { adrDateTime, adrLabel, adrLineage, adrStatusTone } from './adr-model';
import type { AdrReviewAction } from './useAdrRegistry';

const card = 'rounded-xl border border-border bg-card/60 p-4';
const sectionTitle = 'text-xs font-semibold uppercase tracking-wide text-muted-foreground';

/**
 * One decision, open for reading and review. Review acts on exactly the revision shown: when the
 * register reports a newer one, the actions lock until it is reloaded. The written reason is
 * kept across such refreshes and starts empty for each revision.
 */
export function AdrDecisionView({
  record,
  records,
  stale,
  busy,
  form,
  checkReport,
  client,
  onOpen,
  onReload,
  onRunChecks,
  onExport,
  onEdit,
  onReplace,
  onReview,
}: {
  record: ArchitectureDecision;
  /** The loaded register, for the decision's line of succession. */
  records: readonly AdrSummary[];
  stale: boolean;
  busy: boolean;
  /** A draft is open: no second draft starts from here. */
  form: boolean;
  checkReport: ArchitectureDecisionCompliance | null;
  client: AdrClient;
  onOpen: (id: string) => void;
  onReload: () => void;
  onRunChecks: () => void;
  onExport: (format: 'markdown' | 'json') => void;
  onEdit: () => void;
  onReplace: () => void;
  onReview: (action: AdrReviewAction, reason: string) => void;
}) {
  const { t } = useAppTranslation();
  const [reason, setReason] = useState('');
  const lineage = adrLineage(record.id, records);
  // The register number comes with the listing; an older engine sends none.
  const number = records.find((summary) => summary.id === record.id)?.number;
  const canReview = !busy && !stale && !!reason.trim();
  const linked = (summary: AdrSummary) => (
    <button
      type="button"
      className="flex w-full items-center gap-2 rounded-lg border border-border/70 px-3 py-2 text-left text-xs hover:bg-accent/50"
      onClick={() => onOpen(summary.id)}
    >
      <HueChip tone={adrStatusTone(summary.status)} className="text-[11px]">
        {t(`activity:adr.status.${summary.status}`)}
      </HueChip>
      <span className="min-w-0 flex-1 truncate font-medium">{summary.title}</span>
      <span className="font-mono text-[11px] text-muted-foreground">{adrLabel(summary)}</span>
    </button>
  );
  return (
    <article className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {number !== undefined && (
            <span className="font-mono text-sm font-semibold text-muted-foreground">#{number}</span>
          )}
          <HueChip tone={adrStatusTone(record.status)}>
            {t(`activity:adr.status.${record.status}`)}
          </HueChip>
          <span className="rounded-md bg-muted/50 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
            r{record.revision}
          </span>
        </div>
        <h3 className="text-lg font-semibold leading-snug">{record.title}</h3>
        <p className="break-all font-mono text-[11px] text-muted-foreground">
          {record.id} · r{record.revision} · {t(`activity:adr.status.${record.status}`)}
        </p>
        <p className="text-xs text-muted-foreground">{t('activity:adr.notVerification')}</p>
      </header>
      {stale && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
        >
          <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
          <p className="min-w-0 flex-1">{t('activity:adr.staleReview')}</p>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onReload}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t('activity:adr.reloadDecision')}
          </Button>
        </div>
      )}
      <AdrFields record={record} />
      {(lineage.before.length > 0 ||
        lineage.after.length > 0 ||
        record.supersedes ||
        record.supersededBy) && (
        <section className={`${card} space-y-2`}>
          <h4 className={sectionTitle}>{t('activity:adr.lineage')}</h4>
          {lineage.before.map((summary) => (
            <div key={summary.id} className="space-y-1">
              {linked(summary)}
              <ArrowDown className="mx-auto size-3.5 text-muted-foreground" aria-hidden="true" />
            </div>
          ))}
          {(lineage.before.length > 0 || lineage.after.length > 0) && (
            <div className="rounded-lg border border-primary/40 bg-primary/5 px-3 py-2 text-xs font-semibold">
              {record.title}
            </div>
          )}
          {lineage.after.map((summary) => (
            <div key={summary.id} className="space-y-1">
              <ArrowDown className="mx-auto size-3.5 text-muted-foreground" aria-hidden="true" />
              {linked(summary)}
            </div>
          ))}
          {record.supersedes && !lineage.before.length && (
            <p className="break-all text-xs">
              {t('activity:adr.fields.supersedes')}: {record.supersedes}
            </p>
          )}
          {record.supersededBy && !lineage.after.length && (
            <p className="break-all text-xs">
              {t('activity:adr.supersededBy')}: {record.supersededBy}
            </p>
          )}
        </section>
      )}
      {(!!record.checks?.length ||
        record.status === 'accepted' ||
        record.status === 'proposed') && (
        <section className={`${card} space-y-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <ShieldCheck className="size-4 text-muted-foreground" aria-hidden="true" />
            <h4 className={`${sectionTitle} flex-1`}>{t('activity:adr.checks.title')}</h4>
            {record.status === 'accepted' && !!record.checks?.length && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || stale}
                onClick={onRunChecks}
              >
                {t('activity:adr.checks.run')}
              </Button>
            )}
          </div>
          {!record.checks?.length && (
            <p className="text-sm text-muted-foreground">
              {t('activity:adr.checks.status.not_configured')}
            </p>
          )}
          {record.checks?.map((check) => (
            <p className="break-words font-mono text-xs" key={check.id}>
              <span className="font-semibold">{check.id}</span>:{' '}
              {t(`activity:adr.checks.kinds.${check.kind}`)} · {check.path}
              {'text' in check
                ? ` · ${check.text}`
                : check.kind === 'json_equals'
                  ? ` · ${check.pointer} = ${JSON.stringify(check.value)}`
                  : ''}
            </p>
          ))}
          {!stale && checkReport && (
            <div role="status" className="space-y-1.5 rounded-lg border border-border p-3 text-xs">
              <p className="font-semibold">
                {t('activity:adr.checks.result')}:{' '}
                {t(`activity:adr.checks.status.${checkReport.status}`)}
              </p>
              <p className="text-muted-foreground">
                <time dateTime={checkReport.checkedAt} title={checkReport.checkedAt}>
                  {adrDateTime(checkReport.checkedAt, displayLocale())}
                </time>
              </p>
              {checkReport.results.map((result, index) => (
                <p key={index} className="flex flex-wrap items-baseline gap-2 break-words">
                  <HueChip
                    tone={
                      result.status === 'pass'
                        ? 'success'
                        : result.status === 'fail'
                          ? 'destructive'
                          : 'warning'
                    }
                    className="text-[11px]"
                  >
                    {t(`activity:adr.checks.status.${result.status}`)}
                  </HueChip>
                  <span className="font-mono">
                    {result.checkId} · {result.path}
                  </span>
                  {result.message && (
                    <span className="block w-full text-muted-foreground">{result.message}</span>
                  )}
                </p>
              ))}
            </div>
          )}
        </section>
      )}
      {record.resolvedBy && (
        <p className="break-words text-xs text-muted-foreground">
          {t('activity:adr.reviewedBy')}: {record.resolvedBy} · {record.resolutionReason}
        </p>
      )}
      <AdrHistory key={`${record.id}:${record.revision}`} record={record} client={client} />
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button type="button" variant="outline" size="sm" onClick={() => onExport('markdown')}>
          <FileDown className="size-3.5" aria-hidden="true" />
          {t('activity:adr.export')}
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onExport('json')}>
          <FileJson className="size-3.5" aria-hidden="true" />
          {t('activity:adr.exportJson')}
        </Button>
        {record.status === 'proposed' && (
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={onEdit}>
            <PencilLine className="size-3.5" aria-hidden="true" />
            {t('activity:adr.edit')}
          </Button>
        )}
        {record.status === 'accepted' && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy || stale || form}
            onClick={onReplace}
          >
            <GitBranchPlus className="size-3.5" aria-hidden="true" />
            {t('activity:adr.replace')}
          </Button>
        )}
      </div>
      {(record.status === 'proposed' || record.status === 'accepted') && !form && (
        <section className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
          <label className="block space-y-1.5 text-xs font-medium">
            <span>{t('activity:adr.reason')}</span>
            <textarea
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={reason}
              maxLength={4000}
              rows={3}
              onChange={(event) => setReason(event.target.value)}
              disabled={busy}
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            {record.status === 'proposed' ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canReview}
                  onClick={() => onReview('reject', reason)}
                >
                  {t('activity:adr.reject')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!canReview}
                  onClick={() => onReview('accept', reason)}
                >
                  {t('activity:adr.accept')}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canReview}
                onClick={() => onReview('deprecate', reason)}
              >
                {t('activity:adr.deprecate')}
              </Button>
            )}
          </div>
        </section>
      )}
    </article>
  );
}
