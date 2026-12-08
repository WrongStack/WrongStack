import type { LoomItemKind, LoomLibraryEntry } from '@wrongstack/webui-protocol';
import { Upload } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';

const KINDS: LoomItemKind[] = ['pipeline', 'profile', 'prompt'];
const TIERS = ['all', 'bundled', 'user', 'project'] as const;

/** The library in the side bar: search, filter by kind, tier and tag, import. */
export function LoomLibraryList({
  library,
  selected,
  onPick,
  onImport,
}: {
  library: LoomLibraryEntry[];
  selected: string | null;
  onPick(kind: LoomItemKind, ref: string, trigger: HTMLButtonElement): void;
  onImport(trigger: HTMLButtonElement): void;
}) {
  const { t } = useAppTranslation('activity');
  const [kind, setKind] = useState<LoomItemKind>('pipeline');
  const [tier, setTier] = useState<(typeof TIERS)[number]>('all');
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return library.filter(
      (entry) =>
        entry.kind === kind &&
        (tier === 'all' || entry.tier === tier) &&
        (!q ||
          [entry.id, entry.title, entry.description, ...(entry.tags ?? [])]
            .filter(Boolean)
            .some((v) => String(v).toLowerCase().includes(q))),
    );
  }, [library, kind, tier, query]);
  return (
    <div className="flex flex-col gap-2 px-1" data-testid="loom-library">
      <div className="flex flex-wrap gap-1 text-xs">
        {KINDS.map((k) => (
          <button
            key={k}
            type="button"
            aria-pressed={kind === k}
            className={cn(
              'rounded px-1.5 py-1 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11',
              kind === k ? 'bg-accent' : 'hover:bg-accent/60',
            )}
            onClick={() => setKind(k)}
          >
            {t(`loom.library.kinds.${k}`)}
          </button>
        ))}
        <button
          type="button"
          className="ml-auto flex items-center gap-1 rounded px-1.5 py-1 hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:min-h-11"
          onClick={(event) => onImport(event.currentTarget)}
        >
          <Upload className="h-3 w-3" />
          {t('loom.library.import')}
        </button>
      </div>
      <div className="flex gap-1">
        <input
          className="h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-xs"
          placeholder={t('loom.library.search')}
          aria-label={t('loom.library.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          className="h-7 rounded-md border border-input bg-background px-1 text-[11px]"
          value={tier}
          aria-label={t('loom.editor.tier')}
          onChange={(e) => setTier(e.target.value as (typeof TIERS)[number])}
        >
          {TIERS.map((value) => (
            <option key={value} value={value}>
              {t(`loom.library.tier.${value}`)}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 ? (
        <p className="px-1 text-muted-foreground text-xs">{t('loom.library.empty')}</p>
      ) : null}
      {shown.map((entry) => (
        <button
          key={entry.ref}
          type="button"
          onClick={(event) => onPick(entry.kind, entry.ref, event.currentTarget)}
          aria-pressed={selected === entry.ref}
          className={cn(
            'flex w-full min-w-0 flex-col rounded-md px-2 py-2 text-left hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11',
            selected === entry.ref && 'bg-accent',
          )}
        >
          <span className="flex w-full min-w-0 flex-wrap items-start gap-1.5 text-sm">
            <span className="min-w-0 flex-1 wrap-anywhere font-medium">
              {entry.title ?? entry.id}
            </span>
            {entry.trusted === false ? (
              <span className="text-[10px] text-warning">{t('loom.library.untrusted')}</span>
            ) : null}
            <span className="ml-auto text-[10px] text-muted-foreground">{entry.tier}</span>
          </span>
          {entry.description ? (
            <span className="truncate text-muted-foreground text-[11px]">{entry.description}</span>
          ) : null}
          {entry.tags?.length ? (
            <span className="truncate text-[10px] text-muted-foreground">
              {entry.tags.map((tag) => `#${tag}`).join(' ')}
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}
