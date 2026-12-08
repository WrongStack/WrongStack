import { Filter, GitBranch, GitFork, RefreshCw, Search } from 'lucide-react';
import { PageMotif } from '@/components/PageMotif';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import type { HistoryRef } from './repository-history-model';

/** Title bar, current branch, refresh, commit search, and the compact branch filter. */
export function RepositoryHistoryHeader({
  currentBranch,
  loading,
  onRefresh,
  query,
  setQuery,
  activeRef,
  refs,
  onSelectRef,
}: {
  currentBranch: string | undefined;
  loading: boolean;
  onRefresh: () => void;
  query: string;
  setQuery: (value: string) => void;
  activeRef: string;
  refs: readonly HistoryRef[] | undefined;
  onSelectRef: (ref: string) => void;
}) {
  const { t } = useAppTranslation();
  return (
    <header className="ws-page-header shrink-0 border-b border-border/70 backdrop-blur-xl">
      <PageMotif kind="flow" />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="ws-page-icon flex size-8 shrink-0 items-center justify-center rounded-xl border border-primary/25 bg-primary/10 text-primary shadow-[0_0_22px_hsl(var(--primary)/0.12)]">
              <GitFork className="h-4 w-4" />
            </span>
            <div>
              <h1 className="tracking-tight">{t('activity:repositoryHistory.title')}</h1>
            </div>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <span
            title={currentBranch}
            className="hidden min-w-0 max-w-64 items-center rounded-full border border-border/70 bg-background/55 px-2.5 py-1 font-mono text-[10px] text-muted-foreground sm:inline-flex"
          >
            <GitBranch className="mr-1.5 size-3 shrink-0 text-primary" />
            <span className="truncate">{currentBranch || '—'}</span>
          </span>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex size-9 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-border/70 bg-background/55 text-xs text-muted-foreground transition-colors hover:border-primary/35 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-11 sm:w-auto sm:px-2.5"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />
            <span className="sr-only sm:not-sr-only">
              {t('activity:repositoryHistory.refresh')}
            </span>
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 grow basis-48">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('activity:repositoryHistory.searchPlaceholder')}
            aria-label={t('activity:repositoryHistory.searchLabel')}
            className="h-9 w-full min-w-0 rounded-lg border border-border/70 bg-background/60 pl-9 pr-3 text-xs outline-none transition focus:border-primary/50 focus:ring-2 focus:ring-primary/10 pointer-coarse:h-11"
          />
        </label>
        <label className="relative min-w-0 max-w-full xl:hidden">
          <Filter className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <select
            aria-label={t('activity:repositoryHistory.filterBranchesLabel')}
            value={activeRef}
            onChange={(event) => onSelectRef(event.target.value)}
            className="h-9 w-full max-w-48 truncate appearance-none rounded-lg border border-border/70 bg-background/60 pl-8 pr-3 text-xs focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:h-11"
          >
            <option value="">{t('activity:repositoryHistory.allBranches')}</option>
            {refs?.map((ref) => (
              <option key={ref.name} value={ref.name}>
                {ref.shortName}
              </option>
            ))}
          </select>
        </label>
      </div>
    </header>
  );
}
