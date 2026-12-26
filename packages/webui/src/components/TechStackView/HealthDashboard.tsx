import { useAppTranslation } from '@/i18n';
import type { TechStackTrendPoint } from '@/stores/techstack-store';

export function HealthDashboard({ points }: { points: readonly TechStackTrendPoint[] }) {
  const { t } = useAppTranslation();
  const current = points.at(-1);
  if (!current) return null;
  const { dependencies: total, checked, registryChecked, licensed, blocked } = current;
  const unknown = t('activity:techStack.healthUnknown', { defaultValue: 'Not measured' });
  const missing = checked === undefined ? undefined : Math.max(0, total - checked);
  const metrics = [
    [
      t('activity:techStack.healthAffected', { defaultValue: 'Affected instances' }),
      current.vulnerable || checked ? current.vulnerable : unknown,
    ],
    [
      t('activity:techStack.healthUnchecked', { defaultValue: 'Unchecked instances' }),
      missing ?? unknown,
    ],
    [
      t('activity:techStack.healthBlocked', { defaultValue: 'Policy blocks' }),
      current.policy === 'loaded' ? (blocked ?? unknown) : (current.policy ?? unknown),
    ],
    [
      t('activity:techStack.healthOutstanding', { defaultValue: 'Packages awaiting clearance' }),
      current.outstanding ?? unknown,
    ],
  ] as const;
  const coverage = [
    [t('activity:techStack.healthAdvisories', { defaultValue: 'Advisory checks' }), checked],
    [t('activity:techStack.healthRegistry', { defaultValue: 'Registry results' }), registryChecked],
    [t('activity:techStack.license'), licensed],
  ] as const;
  return (
    <section
      aria-label={t('activity:techStack.healthTitle', { defaultValue: 'Dependency health' })}
      className="mb-5 min-w-0 border-y border-border py-3 text-xs text-foreground"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">
          {t('activity:techStack.healthTitle', { defaultValue: 'Dependency health' })}
        </h3>
        <span className="text-muted-foreground">
          {[current.depth, current.coverage, current.createdAt.slice(0, 10)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </header>
      <dl className="my-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-3">
        {metrics.map(([label, value]) => (
          <div key={label}>
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-1 font-mono text-base font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {coverage.map(([label, n]) => (
        <div key={label} className="flex flex-wrap items-center justify-between gap-2 py-1">
          <span className="basis-28">{label}</span>
          {total > 0 && n !== undefined ? (
            <>
              <progress
                className="h-1.5 min-w-8 flex-1 accent-primary"
                aria-label={label}
                value={n}
                max={total}
              />
              <span className="font-mono tabular-nums">
                {n} / {total}
              </span>
            </>
          ) : (
            <span>{unknown}</span>
          )}
        </div>
      ))}
      <p className="my-2 max-w-prose leading-relaxed text-muted-foreground">
        {missing || !total || checked === undefined || current.coverage !== 'full'
          ? t('activity:techStack.healthPartial', {
              defaultValue:
                'Incomplete evidence. Run enrichment for unchecked versions. Missing checks do not clear earlier findings.',
            })
          : t('activity:techStack.healthComplete', {
              defaultValue: 'Advisory coverage counts checked versions, not a guarantee of safety.',
            })}
      </p>
      <details>
        <summary className="cursor-pointer py-2 font-medium focus-visible:outline-2 focus-visible:outline-primary">
          {t('activity:techStack.healthChanges', { defaultValue: 'Changes by analysis' })}
        </summary>
        <p className="mb-2 max-w-prose leading-relaxed text-muted-foreground">
          {t('activity:techStack.healthRule', {
            defaultValue:
              'A package clears only after all observed versions in its workspace check clear. Inventory changes compare consecutive full inventories. A dash means no comparison.',
          })}
        </p>
        <ol className="divide-y divide-border">
          {points
            .slice()
            .reverse()
            .map((point) => (
              <li
                key={point.snapshotId}
                className="flex flex-wrap gap-x-4 gap-y-1 py-2 tabular-nums"
              >
                <time dateTime={point.createdAt}>
                  {point.createdAt.slice(0, 16).replace('T', ' ')}
                </time>
                <span>
                  {t('activity:techStack.healthDelta', {
                    defaultValue:
                      'Added {{added}} · Removed {{removed}} · License changes {{licenses}} · Cleared {{cleared}}',
                    added: point.introduced ?? '—',
                    removed: point.removed ?? '—',
                    licenses: point.licenseChanges ?? '—',
                    cleared: point.confirmedResolved ?? '—',
                  })}
                </span>
                <span>
                  {t('activity:techStack.healthAdvisories', { defaultValue: 'Advisory checks' })}:{' '}
                  {point.checked ?? '—'} / {point.dependencies}
                </span>
              </li>
            ))}
        </ol>
      </details>
    </section>
  );
}
