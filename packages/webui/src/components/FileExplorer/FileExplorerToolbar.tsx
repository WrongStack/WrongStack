import { ArrowDownWideNarrow, Folders, Minimize2, Search, X } from 'lucide-react';
import { useRef } from 'react';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const toolbarActionClass =
  'inline-flex min-h-7 items-center gap-1 px-1.5 text-[11px] transition-colors hover:bg-muted/60 pointer-coarse:min-h-11';

/** Expand/collapse-all, sort toggle and filename search above the file tree. */
export function FileExplorerToolbar({
  dirCount,
  sortBySize,
  searchQuery,
  onExpandAll,
  onCollapseAll,
  onToggleSort,
  onSearchChange,
}: {
  dirCount: number;
  sortBySize: boolean;
  searchQuery: string;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  onToggleSort: () => void;
  onSearchChange: (query: string) => void;
}) {
  const { t } = useAppTranslation();
  const searchInput = useRef<HTMLInputElement>(null);
  return (
    <div className="@container/file-toolbar shrink-0 border-b bg-card/40">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1.5 py-2 @min-[34rem]/file-toolbar:px-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={onExpandAll}
            className={cn(toolbarActionClass, 'text-muted-foreground hover:text-foreground')}
            title={t('activity:fileExplorer.expandAllTitle')}
          >
            <Folders className="h-3 w-3" />
            <span>{t('activity:fileExplorer.expandAll')}</span>
          </button>
          <button
            type="button"
            onClick={onCollapseAll}
            className={cn(toolbarActionClass, 'text-muted-foreground hover:text-foreground')}
            title={t('activity:fileExplorer.collapseAllTitle')}
          >
            <Minimize2 className="h-3 w-3" />
            <span>{t('activity:fileExplorer.collapse')}</span>
          </button>
          <button
            type="button"
            onClick={onToggleSort}
            className={cn(
              toolbarActionClass,
              sortBySize ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
            )}
            title={
              sortBySize
                ? t('activity:fileExplorer.sortByNameTitle')
                : t('activity:fileExplorer.sortBySizeTitle')
            }
          >
            <ArrowDownWideNarrow className="h-3 w-3" />
            <span>
              {sortBySize
                ? t('activity:fileExplorer.sortBySize')
                : t('activity:fileExplorer.sortByName')}
            </span>
          </button>
        </div>
        <span className="ms-auto text-[10px] text-muted-foreground tabular-nums @min-[34rem]/file-toolbar:order-last">
          {t('activity:fileExplorer.folders', { count: dirCount })}
        </span>
        <div className="flex w-full min-w-0 items-center gap-1 border border-border bg-background ps-1.5 @min-[34rem]/file-toolbar:w-56">
          <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <input
            ref={searchInput}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={t('activity:fileExplorer.searchPlaceholder')}
            className="min-h-8 min-w-0 flex-1 bg-transparent px-1 text-sm text-foreground placeholder:text-muted-foreground pointer-coarse:min-h-11 pointer-coarse:text-base"
            aria-label={t('activity:fileExplorer.search')}
          />
          <button
            type="button"
            disabled={!searchQuery}
            onClick={() => {
              onSearchChange('');
              searchInput.current?.focus();
            }}
            className="inline-flex size-8 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground disabled:invisible pointer-coarse:size-11"
            aria-label={t('common:action.clear')}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
