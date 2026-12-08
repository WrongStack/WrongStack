import { ChevronDown, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { i18n, useAppTranslation } from '@/i18n';
import { TabsList, TabsTrigger } from '../ui/tabs';

export interface SettingsTab {
  id: string;
  icon: React.ReactNode;
  labelKey: string;
  descKey?: string;
}

const GROUPS = [
  { key: 'workspace', tabs: ['general', 'fonts', 'display'] },
  {
    key: 'models',
    tabs: ['provider', 'acp-clients', 'acp-doctor', 'jev', 'connection', 'fallbacks', 'routing'],
  },
  { key: 'behavior', tabs: ['agent', 'execution', 'fleet', 'chimera', 'context'] },
  { key: 'system', tabs: ['integrations', 'logs', 'security'] },
] as const;

const SEARCH_SECTIONS: Record<string, string[]> = {
  general: ['general'],
  fonts: ['fonts'],
  display: ['display'],
  provider: ['provider', 'providerModels', 'model', 'oauth', 'modelSchema'],
  'acp-clients': ['tabs'],
  'acp-doctor': ['tabs'],
  jev: ['jev'],
  connection: ['connection'],
  fallbacks: ['fallbacks'],
  routing: ['agent'],
  chimera: ['features'],
  agent: ['agent'],
  execution: ['execution'],
  fleet: ['fleet'],
  integrations: ['integrations', 'mcp'],
  context: ['context'],
  logs: ['logs'],
  security: ['security', 'brain', 'brainOpt', 'allowlist'],
};

function collectText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  return Object.values(value).map(collectText).join(' ');
}

export function SettingsNavigation({
  tabs,
  activeTab,
  onSelect,
}: {
  tabs: SettingsTab[];
  activeTab: string;
  onSelect: (tab: string) => void;
}) {
  const { t } = useAppTranslation();
  const [query, setQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const browseRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const searchIndex = useMemo(
    () =>
      new Map(
        tabs.map((tab) => [
          tab.id,
          [
            t(tab.labelKey),
            tab.descKey ? t(tab.descKey) : '',
            ...(SEARCH_SECTIONS[tab.id] ?? []).map((section) =>
              collectText(i18n.getResource(i18n.language, 'settings', section)),
            ),
          ]
            .join(' ')
            .toLocaleLowerCase(),
        ]),
      ),
    [tabs, t],
  );
  const matches = useMemo(
    () => tabs.filter((tab) => searchIndex.get(tab.id)?.includes(normalizedQuery)),
    [tabs, normalizedQuery, searchIndex],
  );
  const active = tabs.find((tab) => tab.id === activeTab);

  const closePicker = useCallback(() => {
    const browse = browseRef.current;
    if (browse?.getClientRects().length && panelRef.current?.contains(document.activeElement)) {
      browse.focus({ preventScroll: true });
    }
    setMobileOpen(false);
  }, []);

  // Radix can activate a tab before its click event, so observe selection too.
  useEffect(() => {
    closePicker();
    setQuery('');
  }, [activeTab, closePicker]);

  useEffect(() => {
    if (mobileOpen) searchRef.current?.focus({ preventScroll: true });
  }, [mobileOpen]);

  const select = (value: string) => {
    onSelect(value);
    closePicker();
    setQuery('');
  };

  return (
    <nav
      aria-label={t('settings:navigation.label')}
      className="ws-settings-nav min-w-0 lg:sticky lg:top-4"
      onKeyDown={(event) => {
        if (!mobileOpen || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closePicker();
      }}
    >
      <button
        type="button"
        ref={browseRef}
        aria-expanded={mobileOpen}
        aria-controls="settings-navigation-list"
        onClick={() => setMobileOpen((open) => !open)}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-border bg-card px-3 text-left shadow-sm lg:hidden"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
          {active?.icon}
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">
          {active ? t(active.labelKey) : t('settings:title')}
        </span>
        <span className="text-xs text-muted-foreground">{t('settings:navigation.browse')}</span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </button>

      <div
        id="settings-navigation-list"
        ref={panelRef}
        className={`${mobileOpen ? 'block' : 'hidden'} mt-2 rounded-xl border border-border/70 bg-card/90 p-2 shadow-sm lg:mt-0 lg:block lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto`}
      >
        <div className="relative mb-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t('settings:navigation.search')}
            placeholder={t('settings:navigation.search')}
            className="h-9 w-full rounded-lg border border-border bg-background ps-9 pe-10 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:pe-12 pointer-coarse:text-base [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                searchRef.current?.focus();
              }}
              aria-label={t('settings:navigation.clearSearch')}
              className="absolute end-0 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground pointer-coarse:size-11"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        <TabsList
          onKeyDown={(event) => {
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
            const items = Array.from(
              event.currentTarget.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]:not([disabled])',
              ),
            );
            const index = items.indexOf(event.target as HTMLButtonElement);
            if (index < 0 || items.length < 2) return;
            event.preventDefault();
            event.stopPropagation();
            items[
              (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
            ]?.focus();
          }}
          className="flex h-auto max-h-[min(60dvh,28rem)] w-full flex-col items-stretch gap-0 overflow-y-auto overscroll-contain rounded-none border-0 bg-transparent p-0 lg:max-h-none"
        >
          {GROUPS.map((group) => {
            const groupTabs = group.tabs
              .map((id) => matches.find((tab) => tab.id === id))
              .filter((tab): tab is SettingsTab => Boolean(tab));
            if (groupTabs.length === 0) return null;
            return (
              <div key={group.key} className="w-full shrink-0 pt-2 first:pt-0">
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  {t(`settings:navigation.${group.key}`)}
                </p>
                {groupTabs.map((tab) => (
                  <TabsTrigger
                    key={tab.id}
                    value={tab.id}
                    onClick={() => select(tab.id)}
                    onKeyDown={(event) => {
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      // Closing moves focus to Browse; suppress the native click for this key.
                      event.preventDefault();
                      select(tab.id);
                    }}
                    className="min-h-9 w-full justify-start gap-3 rounded-lg border-0 px-3 text-left text-sm font-normal data-[state=active]:bg-primary/10 data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none"
                  >
                    <span className="shrink-0">{tab.icon}</span>
                    <span className="truncate">{t(tab.labelKey)}</span>
                  </TabsTrigger>
                ))}
              </div>
            );
          })}
        </TabsList>
        {matches.length === 0 && (
          <p role="status" className="px-3 py-5 text-center text-sm text-muted-foreground">
            {t('settings:navigation.noResults')}
          </p>
        )}
      </div>
    </nav>
  );
}
