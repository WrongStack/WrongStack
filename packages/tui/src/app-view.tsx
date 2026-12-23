import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppMainColumn } from './app-main-column.js';
import { AppStatusRegion } from './app-status-region.js';
import {
  isBlockingPromptOpen,
  isPickerOverlayOpen,
  resolveAppSidebarLayout,
} from './app-ui-state.js';
import type { AppViewProps } from './app-view-contract.js';
import { AppViewPickers } from './app-view-pickers.js';
import { AppViewSidebar } from './app-view-sidebar.js';
import { useBackgroundStrip } from './background-strip-model.js';
import { BackgroundStrip, backgroundStripRows } from './components/background-strip.js';
import { ChatSearchBar } from './components/chat-search-bar.js';
import { LIVE_TOOL_INSPECT_ID } from './components/history/tool-card-geometry.js';
import { DEFAULT_INPUT_PROMPT, Input, MAX_INPUT_BODY_ROWS } from './components/input.js';
import { InspectOverlay, resolveInspectOverlayContent } from './components/inspect-overlay.js';
import { LiveScrollableHistory, LiveStreamActivityLine } from './components/live-stream-views.js';
import {
  MonitorViewportProvider,
  PanelInputProvider,
  PanelShortcutsProvider,
} from './components/monitor-shell.js';
import { usePlanPanelData } from './components/plan-panel.js';
import { useProviderQuotaCard } from './hooks/use-provider-quota.js';
import {
  useSidebarConnections,
  useSidebarKanban,
  useSidebarProcessList,
  useSidebarWrongProxy,
} from './hooks/use-sidebar-panel-data.js';
import { useTerminalSize } from './hooks/use-terminal-size.js';
import { Box } from './ink.js';
import { useLiveStream } from './live-stream-store.js';
import { setMotionStatic } from './motion.js';
import { estimateSidebarMaxScroll } from './reducers/workspace-panels.js';
import { theme } from './theme.js';
import type { ToolResultViewMode } from './tool-result-view-mode.js';
import type { PanelId } from './ui-contracts.js';
import { glyphs } from './ui-glyphs.js';

const INPUT_PROMPT = DEFAULT_INPUT_PROMPT;
/** Bash-mode composer: shell-prompt glyph, dedicated rail label, run/exit hint. */
const BASH_PROMPT = '$ ';
const BASH_TITLE = 'BASH MODE';
const COMPOSER_HINTS = [
  'Enter send · / commands · ? help',
  '/ commands · ? help',
  '/ cmds · ? help',
  '/ · ?',
];
const BASH_HINT = 'shell command — Enter run · Esc exit';

export function AppView({ host, runtime }: AppViewProps): React.ReactElement {
  const { agent, appVersion, setSuggestions } = host;
  const {
    state,
    activity,
    environment,
    viewState,
    historyScrollRef,
    onScrollInfo,
    bottomRegionRef,
    stableOnKey,
    liveTodos,
    liveSettings,
    liveStatuslineMode,
    layoutStore,
    mailbox,
  } = runtime;
  const [bannerAnimation, setBannerAnimation] = useState(() => ({
    generation: state.historyGen,
    startedAt: Date.now(),
  }));
  // A fresh history (/clear) starts the intro before the new viewport commits.
  // Ordinary viewport remounts and scrolling retain the same timestamp.
  if (bannerAnimation.generation !== state.historyGen) {
    setBannerAnimation({ generation: state.historyGen, startedAt: Date.now() });
  }
  const replayBanner = useCallback(() => {
    setBannerAnimation({ generation: state.historyGen, startedAt: Date.now() });
  }, [state.historyGen]);
  const { workingTimeBase, workingStartedAt } = activity;
  // Stable clock descriptor for the memoized Input; the top rail derives the
  // live chip value from the shared 1s leaf clock.
  const workingClock = useMemo(
    () => ({ base: workingTimeBase, startedAt: workingStartedAt }),
    [workingTimeBase, workingStartedAt],
  );
  const { autonomyLive } = environment;
  const { inputHint, composerStatus, composerAnimationStyle, inputHeight, hideInput } = viewState;
  // Leaves without a style prop (tool stream spinner, composer activity icon)
  // follow the effective style through the motion store.
  useEffect(() => {
    setMotionStatic(composerAnimationStyle === 'static');
  }, [composerAnimationStyle]);
  const showModelReasoning = state.settingsPicker.open
    ? state.settingsPicker.showModelReasoning
    : (liveSettings?.showModelReasoning ?? true);
  const chatSearch = state.chatSearch;
  const chatSearchJumpSeq = chatSearch?.jumpSeq ?? 0;
  const chatSearchEntryId = chatSearch?.selectedEntryId ?? null;
  // Each jumpSeq bump is one explicit "show me this match" request; the
  // selection alone must not re-scroll while the user pages around.
  useEffect(() => {
    if (chatSearchEntryId !== null) historyScrollRef.current?.scrollToEntry(chatSearchEntryId);
  }, [chatSearchJumpSeq]);
  const messageJumpEntryId = state.messageJump.entryId;
  useEffect(() => {
    if (messageJumpEntryId !== null) historyScrollRef.current?.scrollToEntry(messageJumpEntryId);
  }, [state.messageJump.seq]);
  const blockingPrompt = isBlockingPromptOpen(state);
  // Reuses the composer's rail, so showing it does not move the chat.
  const scrollHint = state.historyScrolled
    ? `↓ scrolled up · ${state.buffer.length === 0 ? 'End' : 'Ctrl+End'} latest message`
    : '';
  const foregroundPrompt = blockingPrompt || isPickerOverlayOpen(state);
  // Bash mode relabels the whole composer (`$` prompt, warn-colored rail,
  // BASH MODE title) so the shell-command state is unmistakable at a glance.
  const bashMode = state.bashMode;
  const [localSelectionMode, setLocalSelectionMode] = useState<'block' | 'text' | null>(null);
  const selectionMode = state.settingsPicker.open
    ? state.settingsPicker.selectionMode
    : (localSelectionMode ?? liveSettings?.selectionMode ?? 'block');
  const [selectionModeError, setSelectionModeError] = useState('');
  const selectionModeRef = useRef(selectionMode);
  selectionModeRef.current = selectionMode;
  useEffect(() => {
    if (state.settingsPicker.open || localSelectionMode === liveSettings?.selectionMode)
      setLocalSelectionMode(null);
  }, [liveSettings?.selectionMode, state.settingsPicker.open, localSelectionMode]);
  const selectionSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const selectionSaveVersion = useRef(0);
  const toggleSelectionMode = () => {
    const next = selectionModeRef.current === 'block' ? 'text' : 'block';
    selectionModeRef.current = next;
    const version = ++selectionSaveVersion.current;
    historyScrollRef.current?.clearSelection();
    setLocalSelectionMode(next);
    setSelectionModeError('');
    selectionSaveQueue.current = selectionSaveQueue.current.then(async () => {
      try {
        const current = host.getSettings?.();
        const error = current
          ? await host.saveSettings?.({ ...current, selectionMode: next })
          : 'Selection mode could not be saved';
        if (error) throw new Error(error);
      } catch {
        if (version === selectionSaveVersion.current) {
          setLocalSelectionMode(null);
          setSelectionModeError('Could not save selection mode');
        }
      }
    });
  };
  const toolResultViewMode = state.settingsPicker.open
    ? state.settingsPicker.toolResultViewMode
    : (liveSettings?.toolResultViewMode ?? 'normal');

  // ── Sidebar layout ──────────────────────────────────────────────────
  const { columns: termCols } = useTerminalSize({ fallbackColumns: 80 });
  const {
    panelPositions,
    sidebarWidth,
    sidebarContentWidth,
    mainColumnWidth,
    sidebarTwinRowCount,
    sidebarSlots,
    effectiveSwarmOnSidebar,
  } = resolveAppSidebarLayout(state, termCols, liveSettings, mailbox.mailboxPanelOpen);
  const routedToSidebar = (id: PanelId): boolean => panelPositions[id] === 'sidebar';

  const backgroundStrip = useBackgroundStrip();
  // Selected so the App re-renders when the activity row appears or goes,
  // not on every stream flush that updates its counters.
  const streamActivityVisible = useLiveStream((live) => live.streamActivity !== null);
  const activityRows = !hideInput && streamActivityVisible ? 1 : 0;
  const backgroundRows = !hideInput ? backgroundStripRows(backgroundStrip) : 0;
  const searchRows = chatSearch && !hideInput ? 2 : 0;
  // Leave room for history and a panel with borders, a title, a selection,
  // and a close hint, even when the statusline is set to detailed.
  const maxStatusRows = Math.max(
    1,
    runtime.termRows - activityRows - backgroundRows - searchRows - 6,
  );
  const statusRows = Math.min(runtime.statusBarRows, maxStatusRows);
  const maxInputBodyRows = Math.max(
    1,
    Math.min(
      MAX_INPUT_BODY_ROWS,
      runtime.termRows - statusRows - activityRows - backgroundRows - searchRows - 3,
    ),
  );
  const effectiveInputHeight =
    state.helpPanel.open || viewState.panelOwnsInput
      ? 0
      : Math.min(inputHeight, maxInputBodyRows + 2);
  const pickerMaxRows = Math.max(
    1,
    runtime.termRows - statusRows - effectiveInputHeight - activityRows - backgroundRows - 1,
  );

  const sidebarSlotVisible = (id: PanelId): boolean =>
    sidebarWidth > 0 && sidebarSlots.visible.includes(id);
  // Use an estimate before the right viewport has measured its contents.
  const sidebarMaxScroll =
    state.sidebarMaxScroll ??
    estimateSidebarMaxScroll(
      state,
      Math.max(1, runtime.termRows - 2 - sidebarTwinRowCount),
      effectiveSwarmOnSidebar,
    );

  const sidebarProcessData = useSidebarProcessList(sidebarSlotVisible('processList'));
  const sidebarConnectionsData = useSidebarConnections(
    agent.ctx.projectRoot,
    sidebarWidth > 0 && (liveStatuslineMode !== 'minimum' || sidebarSlotVisible('connections')),
  );
  // Plan quota of the provider/model in use — push-driven, dormant with no rail.
  const sidebarQuotaCard = useProviderQuotaCard(
    sidebarWidth > 0,
    environment.liveProvider,
    environment.liveModel,
  );
  const sidebarKanbanData = useSidebarKanban(agent.ctx.projectRoot, sidebarSlotVisible('kanban'));

  // WrongProxy status panel — gated on the master switch via the
  // picker's draft while the settings picker is open (so the panel
  // tracks ←/→ edits synchronously, matching the pattern in
  // `effectivePanelPositionsInput`/`effectiveAgentSwarmPanelMode` in
  // `app-ui-state.ts`) and the persisted `liveSettings` once the
  // picker is closed. Without the dual-source read, the user can
  // toggle WrongProxy on via the picker and watch the card NOT
  // appear until an unrelated render after async persistence lands.
  const wrongProxyEnabled = state.settingsPicker.open
    ? state.settingsPicker.wrongProxyEnabled === true
    : liveSettings?.wrongProxyEnabled === true;
  const wrongProxyUrl = state.settingsPicker.open
    ? state.settingsPicker.wrongProxyUrl
    : liveSettings?.wrongProxyUrl;
  const sidebarWrongProxyData = useSidebarWrongProxy(
    wrongProxyUrl,
    wrongProxyEnabled && sidebarWidth > 0,
  );
  const sidebarPlanData = usePlanPanelData(
    agent.ctx.projectRoot,
    agent.ctx.session?.id ?? null,
    sidebarSlotVisible('plan'),
  );

  // Only the live-tool inspect view follows the tool tail; any other overlay
  // (or none) must not re-render the App as tool output streams.
  const inspectingLiveTool = state.inspectOverlay?.entryId === LIVE_TOOL_INSPECT_ID;
  const inspectToolStream = useLiveStream((live) => (inspectingLiveTool ? live.toolStream : null));
  const inspectContent = state.inspectOverlay
    ? resolveInspectOverlayContent(state.inspectOverlay, state.entries, inspectToolStream)
    : null;

  const onToolResultViewChange = useCallback(
    (entryIds: readonly number[], mode: ToolResultViewMode) => {
      runtime.dispatch({ type: 'toolResultViewSet', entryIds, mode });
    },
    [runtime.dispatch],
  );

  const onInspectScroll = useCallback(
    (delta: number | 'start' | 'end') => {
      runtime.dispatch({ type: 'inspectOverlayScroll', delta });
    },
    [runtime.dispatch],
  );
  const onInspectScrollLimit = useCallback(
    (maxScroll: number) => {
      runtime.dispatch({ type: 'inspectOverlayScroll', delta: 0, maxScroll });
    },
    [runtime.dispatch],
  );

  const onInspectClose = useCallback(() => {
    runtime.dispatch({ type: 'inspectOverlayClose' });
  }, [runtime.dispatch]);

  return (
    <PanelInputProvider value={!foregroundPrompt}>
      <PanelShortcutsProvider value={viewState.panelOwnsInput || state.buffer.length === 0}>
        <Box
          flexDirection="column"
          width={termCols}
          height={runtime.termRows}
          overflowY="hidden"
          justifyContent="flex-end"
        >
          <Box flexDirection="row" width={termCols} flexShrink={0} overflowX="hidden">
            <AppMainColumn width={mainColumnWidth} rows={runtime.termRows}>
              {inspectContent && state.inspectOverlay ? (
                <InspectOverlay
                  title={inspectContent.title}
                  body={inspectContent.body}
                  scroll={state.inspectOverlay.scroll}
                  termCols={mainColumnWidth}
                  viewportRows={state.viewportRows}
                  onScroll={onInspectScroll}
                  onScrollLimit={onInspectScrollLimit}
                  onClose={onInspectClose}
                  copied={state.copiedEntryId === state.inspectOverlay.entryId}
                  headerRef={runtime.inspectOverlayHeaderRef}
                />
              ) : (
                <LiveScrollableHistory
                  key={`history-gen-${state.historyGen}`}
                  entries={state.entries}
                  viewportRows={state.viewportRows}
                  bannerAnimationStartedAt={
                    composerAnimationStyle === 'static' ? undefined : bannerAnimation.startedAt
                  }
                  onBannerReplay={replayBanner}
                  maxWidth={mainColumnWidth}
                  controllerRef={historyScrollRef}
                  onScrollInfo={onScrollInfo}
                  setSuggestions={setSuggestions}
                  autonomyMode={autonomyLive}
                  nextStepsAutoSubmitLabel={runtime.nextStepsAutoSubmitLabel}
                  nextStepsAutoSubmitDeadlineMs={runtime.nextStepsAutoSubmitDeadlineMs}
                  multiDiffSummaryThreshold={
                    state.settingsPicker.open
                      ? state.settingsPicker.multiDiffSummaryThreshold
                      : (liveSettings?.multiDiffSummaryThreshold ??
                        state.settingsPicker.multiDiffSummaryThreshold)
                  }
                  todos={liveTodos}
                  showModelReasoning={showModelReasoning}
                  markedEntryId={chatSearchEntryId ?? messageJumpEntryId}
                  showSageMemoryInject={
                    state.settingsPicker.open
                      ? state.settingsPicker.showSageMemoryInject
                      : (liveSettings?.showSageMemoryInject ?? false)
                  }
                  toolResultViewMode={toolResultViewMode}
                  toolResultViewOverrides={state.toolResultViewOverrides}
                  selectionMode={selectionMode}
                  onToolResultViewChange={onToolResultViewChange}
                  layoutStore={layoutStore}
                  onRequestOlderEntries={runtime.onRequestOlderEntries}
                />
              )}
              <Box
                flexDirection="column"
                flexShrink={0}
                ref={bottomRegionRef}
                width={mainColumnWidth}
              >
                {chatSearch && !hideInput ? (
                  <ChatSearchBar
                    search={chatSearch}
                    entries={state.entries}
                    includeReasoning={showModelReasoning}
                    width={mainColumnWidth}
                  />
                ) : null}
                {!hideInput ? (
                  <BackgroundStrip fleet={state.fleet} width={mainColumnWidth} />
                ) : null}
                {!hideInput ? (
                  <LiveStreamActivityLine
                    width={mainColumnWidth}
                    running={state.status !== 'idle'}
                  />
                ) : null}
                <Input
                  selectionMode={selectionMode}
                  onSelectionModeToggle={
                    host.getSettings && host.saveSettings ? toggleSelectionMode : undefined
                  }
                  onSelectionBegin={() => historyScrollRef.current?.clearSelection()}
                  prompt={bashMode ? BASH_PROMPT : INPUT_PROMPT}
                  value={state.buffer}
                  cursor={state.cursor}
                  title={
                    bashMode
                      ? BASH_TITLE
                      : `WRONGSTACK${liveStatuslineMode !== 'minimum' && appVersion ? ` v${appVersion}` : ''}`
                  }
                  footerHint={bashMode ? undefined : COMPOSER_HINTS}
                  railIcon={bashMode ? glyphs.terminal : undefined}
                  accent={bashMode ? theme.warn : undefined}
                  status={composerStatus}
                  animationStyle={composerAnimationStyle}
                  hidden={hideInput}
                  placeholderHeight={effectiveInputHeight}
                  maxWidth={mainColumnWidth}
                  maxBodyRows={maxInputBodyRows}
                  disabled={
                    (state.status === 'aborting' && !state.steeringPending) ||
                    state.confirmQueue.length > 0
                  }
                  hint={selectionModeError || (bashMode ? BASH_HINT : inputHint || scrollHint)}
                  onKey={stableOnKey}
                  workingClock={workingClock}
                />
                <MonitorViewportProvider
                  value={{
                    columns: mainColumnWidth,
                    rows: pickerMaxRows,
                    functionKey: foregroundPrompt ? null : viewState.functionPanel,
                  }}
                >
                  <AppViewPickers
                    host={host}
                    runtime={runtime}
                    mainColumnWidth={mainColumnWidth}
                    pickerMaxRows={pickerMaxRows}
                    pickerInputEnabled={!blockingPrompt}
                    routedToSidebar={routedToSidebar}
                    panelPositions={panelPositions}
                  />
                  <AppStatusRegion
                    panelsSuppressed={foregroundPrompt}
                    panelPositions={panelPositions}
                    host={host}
                    runtime={runtime}
                    mainColumnWidth={mainColumnWidth}
                    maxStatusRows={maxStatusRows}
                  />
                </MonitorViewportProvider>
              </Box>
            </AppMainColumn>
            <AppViewSidebar
              host={host}
              runtime={runtime}
              sidebarWidth={sidebarWidth}
              sidebarContentWidth={sidebarContentWidth}
              sidebarScrollOffset={state.sidebarScrollOffset}
              sidebarMaxScroll={sidebarMaxScroll}
              sidebarSlotVisible={sidebarSlotVisible}
              sidebarSlots={sidebarSlots}
              sidebarProcessData={sidebarProcessData}
              sidebarConnectionsData={sidebarConnectionsData}
              sidebarKanbanData={sidebarKanbanData}
              sidebarPlanData={sidebarPlanData}
              sidebarWrongProxyEnabled={wrongProxyEnabled}
              sidebarWrongProxyData={sidebarWrongProxyData}
              sidebarQuotaCard={sidebarQuotaCard}
            />
          </Box>
        </Box>
      </PanelShortcutsProvider>
    </PanelInputProvider>
  );
}
