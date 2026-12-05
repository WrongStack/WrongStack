import { Fragment, type ReactElement, useCallback } from 'react';
import { effectiveAgentSwarmPanelMode, type SidebarLayoutState } from './app-ui-state.js';
import type { AppViewProps } from './app-view-contract.js';
import type { usePlanPanelData } from './components/plan-panel.js';
import { RightSidebar } from './components/sidebar.js';
import { SidebarContent } from './components/sidebar-content.js';
import { SidebarIpcIcons } from './components/sidebar-ipc-icons.js';
import {
  AgentsPanelSidebar,
  ConnectionsPanelSidebar,
  CoordinatorPanelSidebar,
  FleetPanelSidebar,
  GoalPanelSidebar,
  KanbanPanelSidebar,
  PlanPanelSidebar,
  ProcessListPanelSidebar,
  ProjectPickerSidebar,
  QueuePanelSidebar,
  SessionsPanelSidebar,
  TodosPanelSidebar,
  WorktreePanelSidebar,
  WrongProxyPanelSidebar,
} from './components/sidebar-panels.js';
import type { QuotaCardModel } from './components/sidebar-quota-model.js';
import type {
  useSidebarConnections,
  useSidebarKanban,
  useSidebarProcessList,
  useSidebarWrongProxy,
} from './hooks/use-sidebar-panel-data.js';
import { Text } from './ink.js';
import { displayWidth, truncateDisplay } from './terminal-width.js';
import { getActiveThemeName, theme } from './theme.js';
import type { PanelId } from './ui-contracts.js';

function panelLabel(id: PanelId): string {
  return id.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (start) => start.toUpperCase());
}

interface AppViewSidebarProps {
  host: AppViewProps['host'];
  runtime: AppViewProps['runtime'];
  sidebarWidth: number;
  sidebarContentWidth: number;
  /** Current sidebar scroll offset (rows) — positions the scrollbar thumb. */
  sidebarScrollOffset: number;
  /**
   * Estimated scrollable overflow (rows) from `estimateSidebarMaxScroll`,
   * computed by `app-view.tsx` with the same inputs the wheel/press
   * dispatchers thread. > 0 shows the one-column scrollbar in the rail.
   */
  sidebarMaxScroll: number;
  sidebarSlotVisible: (id: PanelId) => boolean;
  sidebarSlots: SidebarLayoutState['sidebarSlots'];
  sidebarProcessData: ReturnType<typeof useSidebarProcessList>;
  sidebarConnectionsData: ReturnType<typeof useSidebarConnections>;
  sidebarKanbanData: ReturnType<typeof useSidebarKanban>;
  sidebarPlanData: ReturnType<typeof usePlanPanelData>;
  /** Master switch from `liveSettings?.wrongProxyEnabled`. The WrongProxy
   *  sidebar panel renders only while this is true; when false the entire
   *  panel returns `null` so it doesn't take a slot in `SIDEBAR_PANEL_LIMIT`
   *  or burn IPC probes. */
  sidebarWrongProxyEnabled: boolean;
  /** Live probe data from `useSidebarWrongProxy`. `null` while the panel
   *  is bootstrapping or the daemon URL hasn't produced a response yet. */
  sidebarWrongProxyData: ReturnType<typeof useSidebarWrongProxy>;
  /** PLAN QUOTA card for the active provider/model (`useProviderQuotaCard`). */
  sidebarQuotaCard?: QuotaCardModel | undefined;
}

export function AppViewSidebar({
  host,
  runtime,
  sidebarWidth,
  sidebarContentWidth,
  sidebarScrollOffset,
  sidebarMaxScroll,
  sidebarSlotVisible,
  sidebarSlots,
  sidebarProcessData,
  sidebarConnectionsData,
  sidebarKanbanData,
  sidebarPlanData,
  sidebarWrongProxyEnabled,
  sidebarWrongProxyData,
  sidebarQuotaCard,
}: AppViewSidebarProps): ReactElement | null {
  const { agent } = host;
  const { state, dispatch, activity, environment, statusbar, liveTodos, liveSettings } = runtime;
  const overview = runtime.liveStatuslineMode === 'minimum';
  const { processMemory, cpuPercent, cpuHistory, rssHistory, heapHistory, totalMem } = activity;
  const { liveModel, liveProvider } = environment;
  const measureScroll = useCallback(
    (maxScroll: number) => {
      if (maxScroll !== state.sidebarMaxScroll)
        dispatch({ type: 'sidebarMeasureScroll', maxScroll });
    },
    [dispatch, state.sidebarMaxScroll],
  );

  if (sidebarWidth <= 0) return null;

  const { visible, hidden } = sidebarSlots;
  const effectiveSidebarRoutes = new Set(visible.filter(sidebarSlotVisible));
  const selected = Math.max(
    0,
    hidden.findIndex((id) => id === state.sidebarOverflowSelection),
  );
  const selectedPanel = hidden[selected];
  // Match the footer's one-cell inset; reserve the action key before fitting the name.
  const footerWidth = sidebarWidth - 1;
  const prefix = `←→ ${selected + 1}/${hidden.length} `;
  const suffix = footerWidth >= 28 ? ' · ↵ show' : ' ↵';
  const overflowHint = selectedPanel
    ? state.sidebarFocused
      ? `${prefix}${truncateDisplay(panelLabel(selectedPanel), footerWidth - displayWidth(prefix + suffix))}${suffix}`
      : `+${hidden.length} more · Shift+Tab`
    : undefined;
  const panels: Record<PanelId, () => ReactElement> = {
    projectPicker: () => (
      <ProjectPickerSidebar
        items={state.projectPicker.items}
        selected={state.projectPicker.selected}
        filter={state.projectPicker.filter}
        hint={state.projectPicker.hint}
        currentProject={agent.ctx.projectRoot}
        width={sidebarContentWidth}
      />
    ),
    fleet: () => (
      <FleetPanelSidebar
        entries={statusbar.entriesWithLeader}
        runningCount={
          Object.values(statusbar.entriesWithLeader).filter((e) => e.status === 'running').length
        }
        nowTick={activity.nowTick}
        width={sidebarContentWidth}
      />
    ),
    agents: () => (
      <AgentsPanelSidebar
        entries={statusbar.entriesWithLeader}
        totalCost={state.fleetCost}
        nowTick={activity.nowTick}
        width={sidebarContentWidth}
      />
    ),
    worktree: () => (
      <WorktreePanelSidebar
        worktrees={state.worktrees}
        nowTick={activity.nowTick}
        width={sidebarContentWidth}
      />
    ),
    plan: () => (
      <PlanPanelSidebar
        openCount={sidebarPlanData.items.filter((item) => item.status === 'open').length}
        inProgressCount={
          sidebarPlanData.items.filter((item) => item.status === 'in_progress').length
        }
        doneCount={sidebarPlanData.items.filter((item) => item.status === 'done').length}
        items={sidebarPlanData.items}
        title={sidebarPlanData.title}
        width={sidebarContentWidth}
      />
    ),
    todos: () => <TodosPanelSidebar todos={liveTodos ?? []} width={sidebarContentWidth} />,
    queue: () => <QueuePanelSidebar items={state.queue} width={sidebarContentWidth} />,
    processList: () => (
      <ProcessListPanelSidebar
        activeCount={sidebarProcessData.activeCount}
        totalCount={sidebarProcessData.totalCount}
        processes={sidebarProcessData.processes}
        width={sidebarContentWidth}
      />
    ),
    goal: () => (
      <GoalPanelSidebar
        goal={state.goalSummary}
        coordinatorRunning={state.goalRun?.monitorOpen ?? false}
        width={sidebarContentWidth}
      />
    ),
    sessions: () => (
      <SessionsPanelSidebar
        liveSessions={state.sessionsPanel.sessions}
        resumeSessions={state.resumePicker.sessions}
        currentSessionId={agent.ctx.session?.id}
        width={sidebarContentWidth}
      />
    ),
    coordinator: () => (
      <CoordinatorPanelSidebar
        running={state.coordinator.monitorOpen || (state.goalRun?.monitorOpen ?? false)}
        activePhases={state.goalRun?.runningPhaseIds.length ?? 0}
        completedPhases={
          state.goalRun
            ? Object.values(state.goalRun.phases).filter((p) => p.status === 'completed').length
            : 0
        }
        phaseNames={state.goalRun ? Object.values(state.goalRun.phases).map((p) => p.name) : []}
        elapsedMs={state.goalRun?.elapsedMs ?? 0}
        width={sidebarContentWidth}
      />
    ),
    kanban: () => (
      <KanbanPanelSidebar
        columns={sidebarKanbanData.columns}
        totalActive={sidebarKanbanData.totalActive}
        activeCardTitles={sidebarKanbanData.activeCardTitles}
        width={sidebarContentWidth}
      />
    ),
    connections: () => (
      <ConnectionsPanelSidebar connections={sidebarConnectionsData} width={sidebarContentWidth} />
    ),
  };

  return (
    <RightSidebar
      width={sidebarWidth}
      maxHeight={runtime.termRows}
      focused={state.sidebarFocused}
      scrollOffset={sidebarScrollOffset}
      maxScroll={state.sidebarMaxScroll ?? sidebarMaxScroll}
      onMeasureScroll={measureScroll}
      statusIcons={
        overview ? undefined : (
          <SidebarIpcIcons connections={sidebarConnectionsData} width={sidebarWidth} />
        )
      }
      overflowHint={overflowHint}
    >
      {overflowHint && !state.sidebarFocused && !overview ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          {overflowHint}
        </Text>
      ) : null}
      {visible.map((id) =>
        sidebarSlotVisible(id) ? <Fragment key={id}>{panels[id]()}</Fragment> : null,
      )}
      {/* WrongProxy status panel — gated on the master switch from
          `liveSettings.wrongProxyEnabled` so it never appears when the
          user has the proxy off. The component itself renders the
          shareable `SidebarPanelFrame` chrome (no nested viewport), and
          `RightSidebar` is the sole owner of width/clipping. The panel
          is intentionally NOT in `PANEL_IDS`: it is not an F-key panel,
          and its slot allocation follows the master switch rather than
          a per-panel "position" preference — see app-view.tsx for the
          `useSidebarWrongProxy` hook that powers it (and the
          `&& sidebarWidth > 0` short-circuit so the probe loop stays
          dormant on narrow terminals). */}
      {sidebarWrongProxyEnabled ? (
        <WrongProxyPanelSidebar proxy={sidebarWrongProxyData} width={sidebarContentWidth} />
      ) : null}

      <SidebarContent
        contextWindow={statusbar.contextWindow}
        contextBreakdown={statusbar.contextBreakdown}
        cacheStats={statusbar.cacheStats}
        quota={sidebarQuotaCard}
        entries={statusbar.entriesWithLeader}
        fleetCounts={statusbar.fleetCounts}
        provider={liveProvider}
        model={liveModel}
        themeName={getActiveThemeName()}
        width={sidebarWidth}
        compact={overview || sidebarWidth <= 24 || runtime.termRows <= 20}
        overview={overview}
        projectName={runtime.projectName}
        todos={liveTodos}
        showSwarmSection={effectiveAgentSwarmPanelMode(state, liveSettings) === 'sidebar'}
        liveSessions={state.sessionsPanel.sessions}
        resumeSessions={state.resumePicker.sessions}
        currentSessionId={agent.ctx.session?.id}
        processMemory={processMemory}
        cpuPercent={cpuPercent}
        cpuHistory={cpuHistory}
        rssHistory={rssHistory}
        heapHistory={heapHistory}
        totalMem={totalMem}
        effectiveSidebarRoutes={effectiveSidebarRoutes}
      />
    </RightSidebar>
  );
}
