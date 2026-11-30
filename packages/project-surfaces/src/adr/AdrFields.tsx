import type { ArchitectureDecisionContent } from '@wrongstack/core/storage';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';

const LISTS = ['alternatives', 'consequences', 'constraints'] as const;

/**
 * A decision's content as sections: the context and the decision itself first and set apart,
 * then the options weighed, what follows from it, its limits, the paths it governs and when to
 * look at it again. `compact` is the quieter form a historical snapshot uses.
 */
export function AdrFields({
  record,
  compact = false,
}: {
  record: ArchitectureDecisionContent;
  compact?: boolean | undefined;
}) {
  const { t } = useAppTranslation();
  // A snapshot sits under its own heading, so its sections are one level further down.
  const Heading = compact ? 'h5' : 'h4';
  const heading = 'text-[11px] font-semibold uppercase tracking-wide text-muted-foreground';
  const text = 'whitespace-pre-wrap break-words text-sm leading-relaxed';
  return (
    <div className={cn('space-y-4', compact && 'space-y-3')}>
      <div>
        <Heading className={heading}>{t('activity:adr.fields.context')}</Heading>
        <p className={cn(text, 'mt-1')}>{record.context || '—'}</p>
      </div>
      <div
        className={cn(!compact && 'rounded-lg border border-primary/25 bg-primary/5 px-3.5 py-3')}
      >
        <Heading className={heading}>{t('activity:adr.fields.decision')}</Heading>
        <p className={cn(text, 'mt-1', !compact && 'font-medium')}>{record.decision || '—'}</p>
      </div>
      <div className={cn('grid gap-4', !compact && '@2xl:grid-cols-3')}>
        {LISTS.map((key) => (
          <div key={key}>
            <Heading className={heading}>{t(`activity:adr.fields.${key}`)}</Heading>
            {record[key].length ? (
              <ul className="mt-1 list-disc space-y-1 pl-4 text-sm marker:text-muted-foreground">
                {record[key].map((item, index) => (
                  <li key={index} className="break-words">
                    {item}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">—</p>
            )}
          </div>
        ))}
      </div>
      <div className={cn('grid gap-4', !compact && '@xl:grid-cols-2')}>
        <div>
          <Heading className={heading}>{t('activity:adr.fields.scope')}</Heading>
          {record.scope.length ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {record.scope.map((path) => (
                <li
                  key={path}
                  className="rounded-md border border-border bg-muted/40 px-2 py-0.5 font-mono text-xs"
                >
                  {path}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">—</p>
          )}
        </div>
        <div>
          <Heading className={heading}>{t('activity:adr.fields.revisitWhen')}</Heading>
          <p className={cn(text, 'mt-1')}>{record.revisitWhen || '—'}</p>
        </div>
      </div>
    </div>
  );
}
