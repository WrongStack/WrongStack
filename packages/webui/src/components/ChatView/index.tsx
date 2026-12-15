import type { LoomChatDraft } from '@wrongstack/project-surfaces/loom/loom-chat-command';
import { ArrowDown, ArrowUp, Bot, ChevronDown, ChevronUp, Loader2, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VList } from 'virtua';
import { MemoryInjectorPanel } from '@/components/MemoryManager/MemoryInjectorPanel';
import { useIsFullChrome } from '@/hooks/useChromeLevel';
import { useAppTranslation } from '@/i18n';
import { agentBelongsToSession } from '@/lib/agent-session';
import { invokePortableCommand } from '@/lib/portable-command-rpc';
import { getToolVisual } from '@/lib/tool-icon';
import { summarizeToolInput, toolDisplayName } from '@/lib/tool-summary';
import { cn } from '@/lib/utils';
import { getWSClient } from '@/lib/ws-client';
import {
  useActiveSessionId,
  useChatStore,
  useConfigStore,
  useFleetStore,
  useSessionLeaderId,
  useSessionStore,
  useUIStore,
} from '@/stores';
import { DEFAULT_LANE_ID } from '@/stores/chat-lanes';
import {
  formatResumeBytes,
  resumeProgressPercent,
  resumeStageLabel,
  useResumeProgressStore,
} from '@/stores/resume-progress-store';
import { ChatInput } from '../ChatInput';
import { CheckpointTimeline } from '../CheckpointTimeline';
import { ContextBreakdownModal } from '../ContextBreakdownModal';
import { ContextWindowEditor } from '../context-editor/ContextWindowEditor';
import { PluginUiBarAndModal } from '../PluginUiModal';
import { ProviderWaitingRoom } from '../ProviderWaitingRoom';
import { SearchOverlay } from '../SearchOverlay';
import { StreamMeter } from '../StreamMeter';
import { ToolStatsModal } from '../ToolStatsModal';
import { WelcomeScreen } from '../WelcomeScreen';
import { shouldAutoClearSubagentFocus } from './AgentTabs';
import { AgentWatchStrip } from './AgentWatchStrip';
import { BackgroundShellStrip } from './BackgroundShellStrip';
import { ChatDisplayToggles } from './ChatDisplayToggles';
import { ChatHeader } from './ChatHeader';
import { ChatLoom } from './ChatLoom';
import { ChatPromptRail } from './ChatPromptRail';
import { ChatRowView } from './ChatRowView';
import { SubagentTranscriptView } from './SubagentTranscriptView';
import { TerminalStrip } from './TerminalStrip';
import { ThinkingBubble } from './ThinkingBubble.js';
import { ToggleSwitch } from './ToggleSwitch';
import { useChatViewState } from './useChatViewState';
import { fmtTok } from './utils.js';

export function ChatView() {
  const { t } = useAppTranslation();
  const state = useChatViewState();
  const fullChrome = useIsFullChrome();

  // ── Subagent chat focus (AgentTabs) ──────────────────────────────
  // Selection lives in ui-store so roster cards / detail sections can jump
  // straight into an agent's transcript.
  const currentSessionId = useActiveSessionId();
  const focusedSubagentId = useUIStore((s) => s.subagentChatFocusId);
  const setSubagentChatFocus = useUIStore((s) => s.setSubagentChatFocus);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const leaderId = useSessionLeaderId(currentSessionId ?? undefined);
  const focusedAgent = useFleetStore((s) =>
    focusedSubagentId != null ? s.agents.get(focusedSubagentId) : undefined,
  );
  const focusedAgentBelongsToCurrentSession =
    !focusedAgent || agentBelongsToSession(focusedAgent.sessionId, currentSessionId);
  const focusedAgentExists = Boolean(focusedAgent) && focusedAgentBelongsToCurrentSession;

  const { userPromptIndexByKey, assistantAfterTargetByKey } = useMemo(() => {
    const userMap = new Map<string, number>();
    const assistantMap = new Map<string, { nextPromptIndex: number | 'head' }>();
    const totalUserPrompts = state.rows.reduce(
      (acc, row) => (row.kind === 'user' ? acc + 1 : acc),
      0,
    );
    let idx = 0;
    for (const row of state.rows) {
      if (row.kind === 'user') {
        userMap.set(row.key, idx);
        idx += 1;
      } else if (row.kind === 'agent') {
        assistantMap.set(row.key, {
          nextPromptIndex: idx < totalUserPrompts ? idx : 'head',
        });
      }
    }
    return { userPromptIndexByKey: userMap, assistantAfterTargetByKey: assistantMap };
  }, [state.rows]);

  const handleBranchFromPrompt = useCallback(
    (promptIndex: number) => {
      const sid = state.sessionId;
      if (!sid) return;
      const suffix = Math.random().toString(36).slice(2, 6);
      const branchName = `fork-p${promptIndex}-${suffix}`;
      void invokePortableCommand('tree', `branch "${branchName}" --at ${promptIndex}`, {
        sessionId: sid,
      }).then(() => {
        getWSClient().listSessions(50);
      });
    },
    [state.sessionId],
  );

  const handleBranchAfterTurn = useCallback(
    (target: number | 'head') => {
      const sid = state.sessionId;
      if (!sid) return;
      const suffix = Math.random().toString(36).slice(2, 6);
      const branchArgs =
        target === 'head'
          ? `branch "fork-head-${suffix}"`
          : `branch "fork-p${target}-${suffix}" --at ${target}`;
      void invokePortableCommand('tree', branchArgs, {
        sessionId: sid,
      }).then(() => {
        getWSClient().listSessions(50);
      });
    },
    [state.sessionId],
  );
  // The leader owns the main pane — a focus pointing at it (e.g. a stray
  // "open chat" on the leader's roster card) just means plain leader chat.
  const subagentMode =
    focusedSubagentId != null && focusedAgentExists && focusedSubagentId !== leaderId;

  // A selected agent can vanish at any moment (removed, clear-finished,
  // session stop), and a leader-directed focus is meaningless — both fall
  // back to the plain leader chat.
  useEffect(() => {
    if (
      shouldAutoClearSubagentFocus(focusedSubagentId, focusedAgentExists) ||
      (focusedSubagentId != null && focusedSubagentId === leaderId)
    ) {
      // Name the tab this clear belongs to: an unscoped write would stamp
      // `null` onto whichever session the flat pointer currently names,
      // which during a tab switch can be the one we just restored.
      setSubagentChatFocus(null, currentSessionId);
    }
  }, [focusedSubagentId, focusedAgentExists, leaderId, setSubagentChatFocus, currentSessionId]);

  // Entering a subagent tab parks the leader composer/overlay — close any open
  // search so the flag can't strand behind an inert pane.
  //
  // Coming back needs no scroll fix-up any more: the leader pane is parked,
  // not unmounted, so it keeps its offset and its row measurements. The old
  // forced `scrollToBottom()` existed only because the VList remounted at the
  // top, and it would now yank the user away from where they were reading.
  useEffect(() => {
    if (subagentMode) setSearchOpen(false);
  }, [subagentMode, setSearchOpen]);

  // Chimera report hydration: when this tab's session becomes active (or the
  // socket opens/reconnects), ask the server for the session's persisted
  // review reports so actionable cards survive page refreshes and tab
  // reopenings — the live `chimera.report_available` event alone cannot
  // backfill history. The response handler (handleChimeraReports) routes by
  // sessionId and only backfills cards the lane has not seen.
  const wsStatus = useConfigStore((s) => s.wsStatus);
  const hydratedSessionId = state.sessionId;
  const wsUrl = useConfigStore((s) => s.wsUrl);
  const projectRoot = useSessionStore((s) => s.projectRoot);
  const loomScope = JSON.stringify([wsUrl, projectRoot, hydratedSessionId]);
  const [loomRequest, setLoomRequest] = useState<{ scope: string; draft: LoomChatDraft } | null>(
    null,
  );
  const consumeLoomDraft = useCallback((draft: LoomChatDraft) => {
    setLoomRequest((current) => (current?.draft === draft ? null : current));
  }, []);
  const reviewLoom = (draft: LoomChatDraft) => {
    if (!hydratedSessionId || subagentMode) return false;
    setLoomRequest({ scope: loomScope, draft });
    return true;
  };
  // Is this tab still waiting for the server to replay its journal? Kept out
  // of the chat lane deliberately — see `resume-progress-store`.
  const isRestoringTranscript = useResumeProgressStore((s) =>
    state.sessionId ? s.startedAt[state.sessionId] !== undefined : false,
  );
  const restoreProgress = useResumeProgressStore((s) =>
    state.sessionId ? s.progress[state.sessionId] : undefined,
  );
  const restorePct = resumeProgressPercent(restoreProgress);
  const restoreStage = resumeStageLabel(restoreProgress?.stage);
  useEffect(() => {
    if (!hydratedSessionId || wsStatus.state !== 'open') return;
    getWSClient().getChimeraReports(hydratedSessionId);
  }, [hydratedSessionId, wsStatus]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[hsl(var(--surface-2)/0.45)]">
      <ChatHeader
        sidebarOpen={state.sidebarOpen}
        toggleSidebar={state.toggleSidebar}
        agentState={state.agentState}
        stateTone={state.stateTone}
        sessionId={state.sessionId}
        renamingTitle={state.renamingTitle}
        setRenamingTitle={state.setRenamingTitle}
        titleDraft={state.titleDraft}
        setTitleDraft={state.setTitleDraft}
        nickname={state.nickname}
        sessionTitle={state.sessionTitle}
        setSessionNickname={state.setSessionNickname}
        historyEntries={state.historyEntries}
        switcherRef={state.switcherRef}
        switcherOpen={state.switcherOpen}
        setSwitcherOpen={state.setSwitcherOpen}
        handleHistorySelect={state.handleHistorySelect}
        iteration={state.iteration}
        autonomy={state.autonomy}
        handleAutonomyChange={state.handleAutonomyChange}
        memoryPanelOpen={state.memoryPanelOpen}
        setMemoryPanelOpen={state.setMemoryPanelOpen}
        activeMemoryCount={state.activeMemoryCount}
        processOpen={state.processOpen}
        setProcessOpen={state.setProcessOpen}
        checkpointOpen={state.checkpointOpen}
        setCheckpointOpen={state.setCheckpointOpen}
        toolStatsOpen={state.toolStatsOpen}
        setToolStatsOpen={state.setToolStatsOpen}
        hasStatusContent={state.hasStatusContent}
        lastInputTokens={state.lastInputTokens}
        ctxPct={state.ctxPct}
        maxContext={state.maxContext}
        cacheStats={state.cacheStats}
        setBreakdownOpen={state.setBreakdownOpen}
        contextLimitWarning={state.contextLimitWarning}
        setEditorOpen={state.setEditorOpen}
        totalTokens={state.totalTokens}
        startTime={state.startTime}
        formatDuration={state.formatDuration}
        onToggleAutoCollapse={state.handleToggleAutoCollapse}
      />
      <PluginUiBarAndModal />
      {/* Messages.
          Both panes stay MOUNTED; the one not in front is parked. The leader
          transcript is virtualized, so swapping it out for a subagent tab used
          to discard its row measurements and scroll offset — returning to the
          leader remounted the VList at the top and re-rendered every message.
          Parking keeps it measuring against this box, so coming back is a
          visibility flip. */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          className={cn(
            'ws-view-pane relative mx-2 mt-2 flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-none border border-border/70 bg-card/55 sm:mx-3 lg:mx-4 lg:mt-3',
            !subagentMode && 'ws-view-parked',
          )}
          {...(!subagentMode ? { inert: true, 'aria-hidden': true } : {})}
        >
          <div className="min-h-0 flex-1 overflow-hidden">
            {/* Only mounted while a subagent is focused: its transcript is a
                plain scroller with nothing worth preserving, and keying it by
                agent id is what resets the scroll between agents. */}
            {subagentMode && focusedSubagentId != null && (
              <SubagentTranscriptView key={focusedSubagentId} agentId={focusedSubagentId} />
            )}
          </div>
        </div>
        <div
          className={cn(
            'ws-chat-surface ws-view-pane relative mx-2 mt-2 min-h-0 min-w-0 flex-1 overflow-hidden border border-border/70 sm:mx-3 lg:mx-4 lg:mt-3',
            subagentMode && 'ws-view-parked',
          )}
          {...(subagentMode ? { inert: true, 'aria-hidden': true } : {})}
        >
          <SearchOverlay />
          {!state.pinnedToBottom && (
            <button
              type="button"
              onClick={state.scrollToBottom}
              className={cn(
                'absolute bottom-4 left-1/2 -translate-x-1/2 z-10 jump-bottom',
                'flex items-center gap-2 px-4 py-2 rounded-md shadow-lg',
                'bg-primary text-primary-foreground text-xs font-medium',
                'hover:bg-primary/90 transition-colors animate-message',
              )}
            >
              <ArrowDown className="h-3.5 w-3.5" />
              {state.unreadCount > 0
                ? `${state.unreadCount} new message${state.unreadCount === 1 ? '' : 's'}`
                : 'Jump to latest'}
            </button>
          )}
          {state.scrolledDeep && (
            <button
              type="button"
              onClick={state.scrollToTop}
              title={t('chat:header.scrollTopTitle')}
              className={cn(
                'absolute top-3 right-3 z-10',
                'flex items-center gap-1 px-2.5 py-1 rounded-md shadow-md border',
                'bg-background/90 backdrop-blur-sm text-[11px] text-muted-foreground',
                'hover:text-foreground hover:bg-background transition-colors animate-message',
              )}
            >
              <ArrowUp className="h-3 w-3" />
              <span>{t('activity:chatView.top')}</span>
            </button>
          )}
          {state.rows.length > 0 && (
            <ChatPromptRail rows={state.rows} list={state.vlistRef} onJump={state.jumpToRow} />
          )}
          {state.rows.length === 0 && !state.isLoading ? (
            <div className="h-full overflow-y-auto overscroll-contain">
              <div className="mx-auto max-w-6xl w-full px-3 sm:px-5 lg:px-6 pt-4 pb-8">
                {/*
                  An empty lane means one of two very different things, and the
                  welcome screen only tells the truth about one of them. While a
                  resume is in flight the server is still replaying this
                  session's journal — seconds on a big one — and showing "start
                  a conversation" over a conversation that is on its way reads
                  as data loss.
                */}
                {isRestoringTranscript ? (
                  <div
                    className="flex flex-col items-center justify-center gap-3 py-16 text-center"
                    role="status"
                    aria-live="polite"
                  >
                    <div className="relative h-12 w-12" aria-hidden="true">
                      <div className="absolute inset-0 rounded-full border-2 border-muted-foreground/20" />
                      <div className="absolute inset-0 rounded-full border-2 border-transparent border-t-primary animate-spin" />
                      <div className="absolute inset-1.5 rounded-full bg-background/80" />
                      <div className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold tabular-nums text-foreground">
                        {restorePct === null ? '...' : `${restorePct}%`}
                      </div>
                    </div>
                    <p className="text-sm font-medium">
                      {t('activity:chatView.restoringTranscript')}
                    </p>
                    <div className="w-full max-w-sm">
                      <div className="mb-1 flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
                        <span className="truncate">{restoreStage}</span>
                        {restoreProgress && restoreProgress.totalBytes > 0 ? (
                          <span className="shrink-0 tabular-nums">
                            {formatResumeBytes(restoreProgress.loadedBytes)} /{' '}
                            {formatResumeBytes(restoreProgress.totalBytes)}
                          </span>
                        ) : (
                          <span className="shrink-0 tabular-nums">reading...</span>
                        )}
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full bg-primary transition-[width] duration-200 ease-out"
                          style={{ width: `${restorePct ?? 12}%` }}
                        />
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground max-w-sm">
                      {t('activity:chatView.restoringTranscriptHint')}
                    </p>
                  </div>
                ) : (
                  <WelcomeScreen />
                )}
              </div>
            </div>
          ) : (
            <VList
              key={state.sessionId ?? '__unbound__'}
              ref={state.vlistRef}
              className="h-full"
              onScroll={state.handleScroll}
              role="log"
              aria-label={t('activity:chatView.chatTranscript')}
              aria-live="polite"
              // The log region is correct as-is (ONE region around the whole
              // transcript, not one per row). The real hazard was streaming:
              // a run rewrites the same text node continuously, so a polite
              // region re-announced every chunk. `aria-busy` tells AT to defer
              // until the turn settles, then announce it once.
              aria-busy={state.isLoading}
            >
              {state.rows.map((row, i) => (
                <ChatRowView
                  key={row.key}
                  row={row}
                  isLoading={state.isLoading}
                  compactMode={state.compactMode}
                  isFirstRow={i === 0}
                  groupToolCalls={state.groupToolCallsPref}
                  sessionId={state.sessionId ?? DEFAULT_LANE_ID}
                  promptIndex={row.kind === 'user' ? userPromptIndexByKey.get(row.key) : undefined}
                  onBranchFromPrompt={state.sessionId ? handleBranchFromPrompt : undefined}
                  branchAfterTurn={
                    row.kind === 'agent' ? assistantAfterTargetByKey.get(row.key) : undefined
                  }
                  onBranchAfterTurn={state.sessionId ? handleBranchAfterTurn : undefined}
                />
              ))}

              {/* Trailing live-activity item */}
              <div
                key="__live"
                id="chat-activity"
                className={cn(
                  'mx-auto max-w-6xl w-full px-3 sm:px-5 lg:px-6',
                  state.compactMode ? 'pb-3' : 'pb-8',
                )}
              >
                <ThinkingBubble />

                {/* Running status bubble */}
                {state.isLoading &&
                  (() => {
                    const activeTool = [...state.messages]
                      .reverse()
                      .find((m) => m.role === 'tool' && m.toolResult === undefined);
                    const activeToolName = activeTool?.toolName ?? '';
                    const activeToolVisual = activeTool ? getToolVisual(activeToolName) : null;
                    const activeToolHint = activeTool
                      ? summarizeToolInput(activeToolName, activeTool.toolInput)
                      : '';
                    return (
                      <div className="flex gap-3 animate-message">
                        <div className="flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center bg-accent text-accent-foreground ring-2 ring-offset-2 ring-offset-background ring-accent/20">
                          <Bot className="h-4 w-4" />
                        </div>
                        <div className="flex flex-col gap-1.5 min-w-0 max-w-[85%] sm:max-w-[52rem]">
                          <div className="rounded-xl px-4 py-2.5 bg-card border border-border/70 text-foreground shadow-sm">
                            <div className="flex flex-wrap items-center gap-2.5 text-sm">
                              <span className="flex gap-1">
                                <span className="h-1.5 w-1.5 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.3s]" />
                                <span className="h-1.5 w-1.5 rounded-full bg-primary/70 animate-bounce [animation-delay:-0.15s]" />
                                <span className="h-1.5 w-1.5 rounded-full bg-primary/70 animate-bounce" />
                              </span>
                              <span className="font-medium text-foreground/90">
                                {state.runningStatus.label}
                              </span>
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {state.runningStatus.elapsed}
                              </span>
                              {state.iteration && (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  · iter {state.iteration.index}
                                  {state.iteration.max > 0 ? `/${state.iteration.max}` : ''}
                                </span>
                              )}
                            </div>
                            {activeTool && activeToolVisual && (
                              <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs text-muted-foreground min-w-0">
                                <Loader2
                                  className="h-3 w-3 shrink-0 animate-spin text-warning"
                                  aria-hidden="true"
                                />
                                <activeToolVisual.Icon
                                  className="h-3 w-3 shrink-0"
                                  style={{ color: activeToolVisual.color }}
                                  aria-hidden="true"
                                />
                                <span className="font-medium text-foreground/85 shrink-0">
                                  {toolDisplayName(activeToolName, activeTool.toolInput)}
                                </span>
                                {activeToolHint && (
                                  <code className="truncate text-muted-foreground/80">
                                    {activeToolHint}
                                  </code>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })()}
              </div>
            </VList>
          )}
        </div>
      </div>

      {/* Composer — parked, not unmounted, while reading a subagent's
          read-only transcript. Unmounting it discarded an unsent draft and
          any staged image attachments the moment a subagent tab was opened. */}
      <div
        className={cn(
          'ws-view-pane shrink-0 bg-[hsl(var(--surface-2)/0.45)] px-2 pb-2 pt-2 sm:px-3 lg:px-4 lg:pb-3',
          subagentMode && 'ws-view-parked',
        )}
        {...(subagentMode ? { inert: true, 'aria-hidden': true } : {})}
      >
        {hydratedSessionId && (
          <div className="mx-auto max-w-6xl">
            <ChatLoom
              sessionId={hydratedSessionId}
              draft={loomRequest?.scope === loomScope ? loomRequest.draft : undefined}
              onDraftConsumed={consumeLoomDraft}
              task={
                isRestoringTranscript
                  ? undefined
                  : state.messages.findLast((m) => m.role === 'user')?.content
              }
              onContinue={
                subagentMode || isRestoringTranscript
                  ? undefined
                  : (text) => {
                      state.setInputCollapsed(false);
                      useUIStore.getState().requestPromptInsert(text);
                    }
              }
            />
          </div>
        )}
        {state.inputCollapsed && state.messages.length > 0 ? (
          <div className="flex items-center gap-1 rounded-lg border border-border/60 bg-card/40 px-3 py-1.5 hover:bg-card/70 hover:border-border/80 transition-colors">
            <button
              type="button"
              onClick={() => state.setInputCollapsed(false)}
              className="flex flex-1 items-center gap-2 text-xs text-muted-foreground/60 hover:text-foreground/80 transition-colors"
            >
              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              <span>{t('chat:input.expandInput', 'Expand input')}</span>
              {fullChrome && state.rows.length > 0 && (
                <span className="ml-auto tabular-nums text-[10px] text-muted-foreground/40">
                  {state.rows.length} msgs ·{' '}
                  {fmtTok(state.totalTokens.input + state.totalTokens.output)}
                </span>
              )}
            </button>
            {state.isLoading && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  getWSClient().sendAbort(state.sessionId ?? undefined);
                  useChatStore.getState().setLoading(false);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 transition-colors"
                title={t('chat:input.abortTitle', 'Stop/Abort')}
                data-testid="collapsed-stop"
              >
                <Square className="h-3 w-3 fill-current" />
                <span>{t('common:action.stop', 'Stop')}</span>
              </button>
            )}
            <ToggleSwitch
              label={t('activity:chatView.autoCollapse')}
              value={state.autoCollapseInput}
              onChange={state.handleToggleAutoCollapse}
            />
          </div>
        ) : (
          <>
            {state.messages.length > 0 && (
              <button
                type="button"
                onClick={() => state.setInputCollapsed(true)}
                className="mb-1 flex w-full items-center gap-1.5 rounded px-2 py-0.5 text-[10px] text-muted-foreground/50 hover:text-muted-foreground/80 transition-colors"
              >
                <ChevronDown className="h-3 w-3" />
                <span>{t('chat:input.collapseInput', 'Collapse')}</span>
              </button>
            )}
            <ProviderWaitingRoom />
            {/* Calm chrome moves these switches into the chat header's
                session-tools menu; full chrome keeps the row. */}
            {fullChrome && (
              <ChatDisplayToggles
                hasStatusContent={state.hasStatusContent}
                totalTokens={state.totalTokens}
                rowsCount={state.rows.length}
                iteration={state.iteration}
                startTime={state.startTime}
                formatDuration={state.formatDuration}
                onToggleAutoCollapse={state.handleToggleAutoCollapse}
              />
            )}
            <div className="ws-chat-input-wrap p-0">
              <div className="max-w-6xl mx-auto">
                <AgentWatchStrip />
                <BackgroundShellStrip />
                <TerminalStrip />
                <StreamMeter />
                <ChatInput
                  onLoomDraft={reviewLoom}
                  onOpenBreakdown={() => state.setBreakdownOpen(true)}
                />
              </div>
            </div>
          </>
        )}
      </div>

      {/* Overlays */}
      {/* ProcessMonitor is mounted once by App.tsx (processMonitorOpen). */}
      <CheckpointTimeline
        open={state.checkpointOpen}
        onClose={() => state.setCheckpointOpen(false)}
      />
      <ContextBreakdownModal
        open={state.breakdownOpen}
        onClose={() => state.setBreakdownOpen(false)}
      />
      <ToolStatsModal open={state.toolStatsOpen} onClose={() => state.setToolStatsOpen(false)} />
      <ContextWindowEditor open={state.editorOpen} onClose={() => state.setEditorOpen(false)} />
      <MemoryInjectorPanel
        open={state.memoryPanelOpen}
        onClose={() => state.setMemoryPanelOpen(false)}
      />
    </div>
  );
}
