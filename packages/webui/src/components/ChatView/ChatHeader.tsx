import {
  Activity,
  AlertTriangle,
  Brain,
  ChevronDown,
  History,
  MoreHorizontal,
  PanelLeftOpen,
  Pencil,
  Terminal,
  Wand2,
  Wrench,
  Zap,
} from 'lucide-react';
import { useIsFullChrome } from '@/hooks/useChromeLevel';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { type SessionHistoryEntry, useUIStore } from '@/stores';
import { useLocalPrefs } from '@/stores/local-prefs';
import { AutonomyPicker } from '../AutonomyPicker';
import { ContextFillBar } from '../ContextBar';
import { ContextModePicker } from '../ContextModePicker';
import { CostChip } from '../CostChip';
import { ModePicker } from '../ModePicker';
import { QuotaChip } from '../QuotaChip';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { fmtTok } from './utils.js';
import { WebuiSessionBranchControl } from './WebuiSessionBranchControl';

export function ChatHeader({
  sidebarOpen,
  toggleSidebar,
  agentState,
  stateTone,
  sessionId,
  renamingTitle,
  setRenamingTitle,
  titleDraft,
  setTitleDraft,
  nickname,
  sessionTitle,
  setSessionNickname,
  historyEntries,
  switcherRef,
  switcherOpen,
  setSwitcherOpen,
  handleHistorySelect,
  iteration,
  autonomy,
  handleAutonomyChange,
  memoryPanelOpen,
  setMemoryPanelOpen,
  activeMemoryCount,
  processOpen,
  setProcessOpen,
  checkpointOpen,
  setCheckpointOpen,
  toolStatsOpen,
  setToolStatsOpen,
  hasStatusContent,
  lastInputTokens,
  ctxPct,
  maxContext,
  cacheStats,
  setBreakdownOpen,
  contextLimitWarning,
  setEditorOpen,
  totalTokens,
  startTime,
  formatDuration,
  onToggleAutoCollapse,
}: {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  agentState: 'idle' | 'streaming' | 'thinking';
  stateTone: string;
  sessionId?: string;
  renamingTitle: boolean;
  setRenamingTitle: (val: boolean) => void;
  titleDraft: string;
  setTitleDraft: (val: string) => void;
  nickname?: string;
  sessionTitle?: string;
  setSessionNickname: (id: string, name: string) => void;
  historyEntries: SessionHistoryEntry[];
  switcherRef: React.RefObject<HTMLDivElement | null>;
  switcherOpen: boolean;
  setSwitcherOpen: React.Dispatch<React.SetStateAction<boolean>>;
  handleHistorySelect: (id: string) => void;
  iteration?: { index: number; max: number } | null;
  autonomy: 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel';
  handleAutonomyChange: (mode: 'off' | 'suggest' | 'auto' | 'eternal' | 'eternal-parallel') => void;
  memoryPanelOpen: boolean;
  setMemoryPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  activeMemoryCount: number;
  processOpen: boolean;
  setProcessOpen: React.Dispatch<React.SetStateAction<boolean>>;
  checkpointOpen: boolean;
  setCheckpointOpen: React.Dispatch<React.SetStateAction<boolean>>;
  toolStatsOpen: boolean;
  setToolStatsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  hasStatusContent: boolean;
  lastInputTokens: number;
  ctxPct: number;
  maxContext: number;
  cacheStats?: {
    readTokens: number;
    writeTokens: number;
    hitRatio: number;
    coverageTokens: number;
    last?: { hitRatio: number } | undefined;
  } | null;
  setBreakdownOpen: (val: boolean) => void;
  contextLimitWarning: { previousMaxContext: number; maxContext: number } | null;
  setEditorOpen: (val: boolean) => void;
  totalTokens: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  startTime: number | null;
  formatDuration: (start: number | null) => string;
  /** Calm chrome hosts the transcript display switches in the session-tools
   *  menu; auto-collapse needs the view's handler (it also re-expands). */
  onToggleAutoCollapse?: (() => void) | undefined;
}) {
  const { t } = useAppTranslation();
  const fullChrome = useIsFullChrome();
  const showThinkingLogs = useLocalPrefs((s) => s.showThinkingLogs);
  const groupToolCalls = useLocalPrefs((s) => s.groupToolCalls);
  const autoCollapseInput = useLocalPrefs((s) => s.autoCollapseInput);
  const compactMode = useUIStore((s) => s.compactMode);
  // Display switches keep the menu open so several can be flipped in a row.
  const keepMenuOpen = (event: Event) => event.preventDefault();
  const cachedTokens = Math.max(0, totalTokens.cacheRead ?? 0);
  const totalPromptTokens = Math.max(
    0,
    totalTokens.input + cachedTokens + (totalTokens.cacheWrite ?? 0),
  );
  const freshTokens = Math.max(0, totalPromptTokens - cachedTokens);
  const cacheHitPct =
    totalPromptTokens > 0
      ? Math.min(100, Math.max(0, (cachedTokens / totalPromptTokens) * 100))
      : 0;
  const freshPct = totalPromptTokens > 0 ? 100 - cacheHitPct : 0;

  return (
    <header className="flex flex-col border-b border-border/70 bg-card/90 backdrop-blur-xl supports-[backdrop-filter]:bg-card/80 shrink-0 sticky top-0 z-20 shadow-sm">
      <div className="flex flex-nowrap items-center gap-2 px-3 py-2 max-md:gap-1 sm:px-4 md:flex-wrap">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden md:flex-[1_1_18rem]">
          {!sidebarOpen && (
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 shrink-0"
              onClick={toggleSidebar}
              title={t('chat:header.openSidebarTitle')}
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          )}
          {!sidebarOpen && (
            <div className="flex items-center gap-1.5 shrink-0 mr-1">
              <div className="w-5 h-5 rounded-md bg-primary flex items-center justify-center">
                <Zap className="h-3 w-3 text-primary-foreground" />
              </div>
            </div>
          )}
          <span
            className={cn(
              'flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium shrink-0 tabular-nums',
              stateTone,
            )}
            title={t('activity:chatHeader.agentStateTitle', { state: agentState })}
          >
            {agentState !== 'idle' && (
              <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
            )}
            <span>{agentState}</span>
          </span>
          {sessionId &&
            (renamingTitle ? (
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  if (titleDraft.trim()) setSessionNickname(sessionId, titleDraft);
                  setRenamingTitle(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (titleDraft.trim()) setSessionNickname(sessionId, titleDraft);
                    setRenamingTitle(false);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    setRenamingTitle(false);
                  }
                }}
                placeholder={t('chat:sessionNamePlaceholder')}
                aria-label={t('chat:sessionNamePlaceholder')}
                className="h-6 px-1.5 text-[11px] bg-background border border-primary/40 rounded-md focus:outline-none focus:ring-1 focus:ring-ring shrink-0 w-36"
              />
            ) : (
              <button
                type="button"
                onClick={() => {
                  setTitleDraft(nickname || sessionTitle || '');
                  setRenamingTitle(true);
                }}
                className="flex min-w-0 flex-1 items-center gap-1 text-[11px] font-medium text-foreground/80 hover:text-foreground truncate max-w-[12rem] px-1 -mx-1 rounded-md hover:bg-muted/50 transition-colors md:flex-none"
                title={t('chat:header.renameTitle')}
              >
                <Pencil className="h-2.5 w-2.5 text-muted-foreground shrink-0" />
                <span className="truncate">
                  {nickname || sessionTitle || t('chat:header.untitled')}
                </span>
              </button>
            ))}
          {sessionId && <WebuiSessionBranchControl sessionId={sessionId} />}
        </div>

        <div className="flex min-w-0 flex-[0_1_auto] flex-wrap items-center justify-end gap-1.5">
          {historyEntries.length > 1 && (
            <div ref={switcherRef} className="relative shrink-0">
              <button
                type="button"
                onClick={() => setSwitcherOpen((v) => !v)}
                className="flex items-center gap-0.5 px-1 py-0.5 rounded-md text-[10px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                title={t('chat:switchSession')}
              >
                <History className="h-3 w-3" />
                <ChevronDown className="h-2.5 w-2.5" />
              </button>
              {switcherOpen && (
                <div className="absolute left-0 top-full mt-1 z-40 w-64 rounded-md border border-border/70 bg-popover ws-dialog p-1 max-h-60 overflow-y-auto">
                  {historyEntries.slice(0, 15).map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => handleHistorySelect(e.id)}
                      className={cn(
                        'w-full text-left px-2 py-1.5 rounded text-xs hover:bg-accent transition-colors',
                        e.isCurrent && 'bg-primary/10',
                      )}
                    >
                      <div className="font-medium truncate">{e.title || t('chat:empty')}</div>
                      <div className="text-[10px] text-muted-foreground font-mono break-words">
                        {e.provider}/{e.model} · {e.tokenTotal.toLocaleString()} tok
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <ModePicker />
            <ContextModePicker />
          </div>
          {iteration && (
            <button
              type="button"
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] font-medium bg-primary/10 text-foreground shrink-0 hover:bg-primary/20 transition-colors cursor-pointer"
              title={t('chat:header.iterationTitle')}
              onClick={() =>
                document
                  .getElementById('chat-activity')
                  ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            >
              <Activity className="h-3 w-3 animate-pulse" />
              {t('activity:chatHeader.iter', { index: iteration.index })}
              {iteration.max > 0 ? `/${iteration.max}` : ''}
            </button>
          )}
          <AutonomyPicker value={autonomy} onChange={handleAutonomyChange} compact />
        </div>

        <div className="ml-auto flex items-center gap-0.5 shrink-0">
          {fullChrome && (
            <Button
              variant={toolStatsOpen ? 'secondary' : 'ghost'}
              size="icon"
              className={cn('h-7 w-7 relative', toolStatsOpen && 'bg-primary/10 text-primary')}
              onClick={() => setToolStatsOpen((v) => !v)}
              title={t('chat:header.toolStatsTitle', 'Tool call stats')}
            >
              <Wrench className="h-4 w-4" />
              {toolStatsOpen && (
                <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
              )}
            </Button>
          )}
          <Button
            variant={memoryPanelOpen ? 'secondary' : 'ghost'}
            size="icon"
            className={cn('h-7 w-7 relative', memoryPanelOpen && 'bg-primary/10 text-primary')}
            onClick={() => setMemoryPanelOpen((v) => !v)}
            title={t('chat:header.memoryContextTitle', 'Memory context')}
          >
            <Brain className="h-4 w-4" />
            {activeMemoryCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-0.5 rounded-full bg-primary text-primary-foreground text-[9px] font-bold flex items-center justify-center tabular-nums">
                {activeMemoryCount}
              </span>
            )}
            {memoryPanelOpen && (
              <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
            )}
          </Button>
          {fullChrome ? (
            <>
              <Button
                variant={processOpen ? 'secondary' : 'ghost'}
                size="icon"
                className={cn('h-7 w-7 relative', processOpen && 'bg-warning/10 text-warning')}
                onClick={() => setProcessOpen((v) => !v)}
                title={t('chat:header.runningProcessesTitle')}
              >
                <Terminal className="h-4 w-4" />
                {processOpen && (
                  <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-warning" />
                )}
              </Button>
              <Button
                variant={checkpointOpen ? 'secondary' : 'ghost'}
                size="icon"
                className={cn('h-7 w-7 relative', checkpointOpen && 'bg-primary/10 text-primary')}
                onClick={() => setCheckpointOpen((v) => !v)}
                title={t('chat:header.checkpointsTitle')}
              >
                <History className="h-4 w-4" />
                {checkpointOpen && (
                  <span className="absolute -bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-primary" />
                )}
              </Button>
            </>
          ) : (
            // Calm: tool stats, running processes and checkpoints share one
            // "session tools" menu that opens the very same overlays.
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  data-testid="chat-header-session-tools"
                  className={cn(
                    'h-7 w-7 relative',
                    (toolStatsOpen || processOpen || checkpointOpen) &&
                      'bg-primary/10 text-primary',
                  )}
                  title={t('chat:header.sessionToolsTitle', 'Session tools')}
                  aria-label={t('chat:header.sessionToolsTitle', 'Session tools')}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  {t('chat:header.sessionToolsTitle', 'Session tools')}
                </DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={toolStatsOpen}
                  onCheckedChange={() => setToolStatsOpen((v) => !v)}
                  className="gap-2"
                >
                  <Wrench className="h-4 w-4" />
                  {t('chat:header.toolStatsTitle', 'Tool call stats')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={processOpen}
                  onCheckedChange={() => setProcessOpen((v) => !v)}
                  className="gap-2"
                >
                  <Terminal className="h-4 w-4" />
                  {t('chat:header.runningProcessesTitle')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={checkpointOpen}
                  onCheckedChange={() => setCheckpointOpen((v) => !v)}
                  className="gap-2"
                >
                  <History className="h-4 w-4" />
                  {t('chat:header.checkpointsTitle')}
                </DropdownMenuCheckboxItem>
                {/* The transcript display switches (full chrome shows them as
                    a row above the composer). Same prefs, same handlers. */}
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t('chat:header.displaySection', 'Display')}</DropdownMenuLabel>
                <DropdownMenuCheckboxItem
                  checked={showThinkingLogs}
                  onSelect={keepMenuOpen}
                  onCheckedChange={() =>
                    useLocalPrefs.getState().set({ showThinkingLogs: !showThinkingLogs })
                  }
                  data-testid="display-toggle-reasoning"
                >
                  {t('activity:chatView.reasoning')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={groupToolCalls}
                  onSelect={keepMenuOpen}
                  onCheckedChange={() =>
                    useLocalPrefs.getState().set({ groupToolCalls: !groupToolCalls })
                  }
                >
                  {t('activity:chatView.groupTools')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem
                  checked={compactMode}
                  onSelect={keepMenuOpen}
                  onCheckedChange={() => useUIStore.getState().toggleCompactMode()}
                >
                  {t('activity:chatView.compact')}
                </DropdownMenuCheckboxItem>
                {onToggleAutoCollapse && (
                  <DropdownMenuCheckboxItem
                    checked={autoCollapseInput}
                    onSelect={keepMenuOpen}
                    onCheckedChange={onToggleAutoCollapse}
                  >
                    {t('activity:chatView.autoCollapse')}
                  </DropdownMenuCheckboxItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>

      {hasStatusContent && (
        <div className="flex items-center justify-between gap-3 overflow-x-auto border-t border-border/60 bg-muted/20 px-3 py-1 text-[11px] text-muted-foreground sm:px-4">
          <div className="flex min-w-max items-center gap-3 tabular-nums">
            {lastInputTokens > 0 && (
              <ContextFillBar
                pct={ctxPct}
                tokens={lastInputTokens}
                maxTokens={maxContext > 0 ? maxContext : undefined}
                {...(cacheStats ? { cache: cacheStats } : {})}
                onClick={() => setBreakdownOpen(true)}
              />
            )}
            <button
              type="button"
              onClick={() => {
                useUIStore.setState({ storyContextRequested: true });
                useUIStore.getState().setCurrentView('session-story');
              }}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] text-muted-foreground hover:text-foreground hover:bg-accent transition-colors shrink-0"
              title={t('activity:story.contextTitle')}
              aria-label={t('activity:story.contextTitle')}
            >
              <Activity className="h-3 w-3" aria-hidden="true" />
              <span>{t('activity:story.tabContext')}</span>
            </button>
            {contextLimitWarning && (
              <span
                role="status"
                className="inline-flex items-center gap-1 rounded-md border border-warning/40 bg-warning/10 px-2 py-0.5 font-medium text-warning"
                title={t('activity:chatView.providerLimitDecreased', {
                  previous: contextLimitWarning.previousMaxContext.toLocaleString(),
                  current: contextLimitWarning.maxContext.toLocaleString(),
                })}
              >
                <AlertTriangle className="h-3 w-3" />
                {t('activity:chatView.providerLimit', {
                  limit: fmtTok(contextLimitWarning.maxContext),
                })}
              </span>
            )}
            <button
              type="button"
              onClick={() => setEditorOpen(true)}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[11px] text-muted-foreground/70 hover:text-foreground hover:bg-accent transition-colors shrink-0"
              title={t('activity:chatView.editContextWindow')}
            >
              <Wand2 className="h-3 w-3" />
              <span>{t('activity:chatView.edit')}</span>
            </button>
            {totalPromptTokens > 0 && (
              <>
                <span
                  className="flex items-center gap-1"
                  title={t('activity:chatHeader.totalPromptContext')}
                >
                  <span className="font-medium text-foreground">{fmtTok(totalPromptTokens)}</span>
                  <span>{t('activity:chatHeader.contextWord')}</span>
                </span>
                {cachedTokens > 0 && (
                  <span
                    className="flex items-center gap-1"
                    title={t('activity:chatHeader.promptCacheReads')}
                  >
                    <span className="font-medium text-foreground">{fmtTok(cachedTokens)}</span>
                    <span>
                      {t('activity:chatHeader.cachedWord', { pct: cacheHitPct.toFixed(1) })}
                    </span>
                  </span>
                )}
                {fullChrome && (
                  <span
                    className="flex items-center gap-1"
                    title={t('activity:chatHeader.freshPromptTokens')}
                  >
                    <span className="font-medium text-foreground">{fmtTok(freshTokens)}</span>
                    <span>{t('activity:chatHeader.freshWord', { pct: freshPct.toFixed(1) })}</span>
                  </span>
                )}
                <span
                  className="flex items-center gap-1"
                  title={t('activity:chatHeader.completionTokens')}
                >
                  <span className="font-medium text-foreground">{fmtTok(totalTokens.output)}</span>
                  <span>{t('activity:chatHeader.completionWord')}</span>
                </span>
                <CostChip />
                <QuotaChip />
              </>
            )}
          </div>
          {startTime && (
            <span className="text-muted-foreground/70 tabular-nums shrink-0">
              {formatDuration(startTime)}
            </span>
          )}
        </div>
      )}
    </header>
  );
}
