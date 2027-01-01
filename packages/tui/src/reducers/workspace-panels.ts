import { listQuotaProviders } from '@wrongstack/core/quota';
import type { Action } from '../app-action-type.js';
import type { State } from '../app-state.js';
import { retainCheckpoints } from '../checkpoint-retention.js';
import {
  SIDEBAR_MISSION_ROWS,
  SIDEBAR_QUOTA_BODY_ROWS,
  type WorktreeRow,
} from '../ui-contracts.js';
import { closePanels } from './helpers.js';

/**
 * Worst-case terminal rows a single mission-row label can occupy after Ink
 * wraps it, used as the wrap multiplier for `computeMaxSidebarScroll()`'s
 * mission-queue reservation. The mission queue renders up to
 * {@link SIDEBAR_MISSION_ROWS} rows in `SidebarContent`; mission labels are
 * full todo content (not pre-truncated) so each row may span multiple
 * lines when the rail is narrow.
 *
 * 10 is the row budget per mission label that derives the scroll-clamp
 * assertion in `tests/sidebar-worklist-wrap.test.tsx` (1 header + 8 × 10
 * + 1 overflow + 1 margin = 83 mission-card rows). Mathematically: at
 * the minimum 16-column sidebar the icon (`▶`/`○`/`✓` = 1 col) and
 * trailing space (1 col) consume 2 columns, leaving 14 columns for
 * label text; a 140-char label fits exactly into 10 × 14 = 140 cols,
 * which is why 10 is the right ceiling for the worst plausible free-
 * form label. Over-estimating is safe — it simply leaves a little
 * blank space at the bottom of the scroll range.
 *
 * Known follow-up: the multiplier is width-blind, so at wide terminals
 * (≥ 100 cols → rail 25 → content 21 cols) the user can scroll a few dozen
 * rows past the actual content end. A future revision could thread
 * `sidebarContentWidth` through the `sidebarScroll` action and scale this
 * constant by an approximate line count for the widest labels. If you
 * change this constant, update the pinned assertion in
 * `tests/sidebar-worklist-wrap.test.tsx` (the scroll-clamp regression test)
 * to match.
 */
const SIDEBAR_MISSION_MAX_WRAP_LINES = 10;

/**
 * Estimate the maximum useful sidebar scroll offset — i.e. how many rows of
 * content exist beyond what the sidebar can display at once. This prevents
 * scrolling past the end into blank space.
 *
 * Layout (mirrors the card layout in SidebarContent in sidebar-content.tsx).
 * Each section is a "card" whose marginBottom gap is counted here too, keeping
 * the ↑↓ scroll clamp aligned with the rendered layout (over-estimating is safe
 * — a little blank space at the end; under-estimating clips content):
 *   - Model/context hero: 13 rows (stage, provider, model, load, meter,
 *     spectrum, tokens, up to 6 composition rows) + 1 margin
 *   - Fleet card: 2 rows (header + summary); margin 0 if agent rows follow
 *   - Agent rows: 2 rows each (name+ctx% / status+tool), capped at 12 agents,
 *     + 1 "+N more" overflow row + 1 margin
 *   - Mission Queue card: 1 header + up to SIDEBAR_MISSION_ROWS todo rows
 *     (each row may wrap to up to SIDEBAR_MISSION_MAX_WRAP_LINES lines at
 *     narrow widths) + 1 overflow + 1 margin
 *   - Sessions card: 1 header + up to 3 live + up to 3 resume, + 1 gap when
 *     both subsections are present (no bottom margin)
 *   - Focus indicator: 1 row + 1 margin, if focused
 *
 * @param state Current app state
 * @param viewportHeight Visible sidebar height in rows (terminal height minus
 *   border 2 + padding). Falls back to 20 when not provided.
 * @param effectiveSwarmOnSidebar Optional override for whether the swarm
 *   panel is on the sidebar using the effective source (picker draft when
 *   open, persisted liveSettings otherwise). When `undefined`, falls back
 *   to the picker draft — which is exact while the picker is open, but
 *   under-reserves the mission queue for a config-only 'sidebar' swarm
 *   mode that has never been opened in the picker.
 * @returns Maximum scroll offset (always >= 0)
 */
function computeMaxSidebarScroll(
  state: State,
  viewportHeight = 20,
  effectiveSwarmOnSidebar?: boolean | undefined,
): number {
  let contentHeight = 0;

  // Model/context hero: stage + provider + model + load + meter + spectrum +
  // token total + up to six composition rows + marginBottom.
  contentHeight += 14;

  // Plan quota card: rendered only once some provider has reported a plan
  // reading. The card model caps its body at SIDEBAR_QUOTA_BODY_ROWS, so this
  // reserves the exact worst case: top cap + header + body + bottom cap.
  if (listQuotaProviders().length > 0) contentHeight += 3 + SIDEBAR_QUOTA_BODY_ROWS;

  // Prompt cache card: header + hit line always render; with cache activity
  // the meter, provider-hit, read and write rows appear, and Anthropic-family
  // providers add the 5m/1h TTL split rows plus the saved-USD row; the
  // coverage row renders when a cached prefix exists. Cache stats live in the
  // TokenCounter (not state), so — like the mission queue below — reserve the
  // worst case: 10 content rows + marginBottom.
  contentHeight += 11;

  // System vitals card (CPU / RAM / HEAP): header + up to 3 metric rows +
  // marginBottom. Only rendered when processMemory or cpuPercent is present
  // (always available in production via useTuiActivity). Worst case 5 rows.
  contentHeight += 5;

  // The effective source for swarm-panel-on-sidebar is dual:
  //   - while the picker is open, the renderer reads the picker draft;
  //   - while the picker is closed, the caller threads the persisted mode.
  const swarmOnSidebar =
    effectiveSwarmOnSidebar ?? state.settingsPicker.showAgentSwarmPanel === 'sidebar';

  // Fleet card + agent rows (only when the swarm panel is on the sidebar).
  if (swarmOnSidebar) {
    const fleetEntries = Object.values(state.fleet);
    const leader = fleetEntries.find((e) => e.id === 'leader' || e.name === 'Leader Agent');
    const runningSubagents = fleetEntries
      .filter((e) => e !== leader)
      .filter((e) => e.status === 'running');
    const agentCap = leader ? 11 : 12;
    const shownAgents = (leader ? 1 : 0) + Math.min(runningSubagents.length, agentCap);

    // One raised card: header + summary + 2 rows per agent, optional overflow,
    // and marginBottom (1).
    contentHeight += 2 + shownAgents * 2;
    if (runningSubagents.length > agentCap) contentHeight += 1;
    contentHeight += 1;
  }

  // Mission Queue card (only when the swarm panel is on the sidebar).
  // Note: todos are a runtime prop (liveTodos), not in state, so we reserve the
  // worst case: header + (SIDEBAR_MISSION_ROWS rows × MAX_WRAP_LINES per row)
  // + overflow row + marginBottom. Each rendered mission label can soft-wrap
  // onto multiple rows at narrow widths (see sidebar-content.tsx — labels pass
  // through unmodified), so the scroll budget must account for that expansion.
  //
  if (swarmOnSidebar) {
    contentHeight += 1 + SIDEBAR_MISSION_ROWS * SIDEBAR_MISSION_MAX_WRAP_LINES + 1 + 1;
  }

  // Sessions card: header + up to 3 live + up to 3 resume (marginBottom 0),
  // plus the 1-row marginTop gap between the live and resume subsections when
  // both are present.
  const liveSessionCount = state.sessionsPanel.sessions.length;
  const resumeSessionCount = state.resumePicker.sessions.length;
  if (liveSessionCount > 0 || resumeSessionCount > 0) {
    contentHeight += 1;
    contentHeight += Math.min(3, liveSessionCount);
    contentHeight += Math.min(3, resumeSessionCount);
    if (liveSessionCount > 0 && resumeSessionCount > 0) contentHeight += 1;
  }

  // Focus indicator: 1 row + marginBottom (1)
  if (state.sidebarFocused) contentHeight += 2;

  const safeViewportHeight =
    Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 20;
  return Math.max(0, contentHeight - safeViewportHeight);
}

/**
 * Estimate the sidebar's maximum useful scroll offset — the exact number
 * the `sidebarScroll` / `sidebarScrollSet` reducer clamp computes. Exported
 * so the scrollbar thumb math (`components/sidebar-scrollbar.tsx`) and the
 * wheel/press dispatchers in `app-key-handler.ts` share one source of truth
 * instead of re-deriving the row budget (drift here would desynchronize
 * the thumb from the real clamp). Mirrors the private
 * {@link computeMaxSidebarScroll}; see its doc for the layout budget.
 */
export function estimateSidebarMaxScroll(
  state: State,
  viewportHeight = 20,
  effectiveSwarmOnSidebar?: boolean | undefined,
): number {
  return computeMaxSidebarScroll(state, viewportHeight, effectiveSwarmOnSidebar);
}

const workspacePanelActionTypes = [
  'toggleMonitor',
  'toggleAgentsMonitor',
  'toggleHelp',
  'toggleTodosMonitor',
  'toggleQueuePanel',
  'toggleProcessList',
  'toggleCronMonitor',
  'togglePlanPanel',
  'closeAllPanels',
  'toggleSidebarFocus',
  'sidebarOverflowSelect',
  'sidebarScroll',
  'sidebarMeasureScroll',
  'sidebarScrollSet',
  'sidebarScrollReset',
  'toggleKanbanPanel',
  'toggleGoalPanel',
  'toggleContextPanel',
  'toggleConnectionsPanel',
  'checkpointReceived',
  'rewindOverlayOpen',
  'rewindOverlayClose',
  'rewindOverlayMove',
  'checkpointFork',
  'forkRequestDone',
  'resumeRequest',
  'resumeRequestDone',
  'sessionRewound',
  'eternalStage',
  'goalSummary',
  'goalRunInit',
  'goalRunPhaseUpdate',
  'goalRunTaskActive',
  'goalRunTaskAgent',
  'goalRunPhaseStatus',
  'goalRunTaskCompleted',
  'goalRunRunningPhases',
  'goalRunElapsed',
  'goalRunMonitorToggle',
  'goalRunReset',
  'sddBoardSnapshot',
  'toggleSddBoardMonitor',
  'sddBoardFocusNext',
  'sddBoardFocusPrev',
  'worktreeUpsert',
  'worktreeRemove',
  'worktreeTimelineEvent',
  'toggleWorktreeMonitor',
] as const satisfies readonly Action['type'][];

type WorkspacePanelAction = Extract<Action, { type: (typeof workspacePanelActionTypes)[number] }>;

const workspacePanelActionTypeSet = new Set<string>(workspacePanelActionTypes);

export function isWorkspacePanelAction(action: Action): action is WorkspacePanelAction {
  return workspacePanelActionTypeSet.has(action.type);
}

/** Long sessions keep only the most recent worktree lifecycle events. */
const MAX_WORKTREE_TIMELINE_EVENTS = 500;

/** Reduces mutually exclusive workspace panels and goal/SDD/worktree views. */
export function reduceWorkspacePanels(state: State, action: WorkspacePanelAction): State {
  switch (action.type) {
    case 'toggleMonitor': {
      const opening = !state.monitorOpen;
      return opening
        ? { ...state, ...closePanels(state), monitorOpen: true }
        : { ...state, monitorOpen: false };
    }
    case 'toggleAgentsMonitor': {
      const opening = !state.agentsMonitorOpen;
      return opening
        ? { ...state, ...closePanels(state), agentsMonitorOpen: true }
        : { ...state, agentsMonitorOpen: false };
    }
    case 'toggleHelp': {
      const opening = !state.helpOpen;
      return opening
        ? { ...state, ...closePanels(state), helpOpen: true }
        : { ...state, helpOpen: false };
    }
    case 'toggleTodosMonitor': {
      const opening = !state.todosMonitorOpen;
      return opening
        ? { ...state, ...closePanels(state), todosMonitorOpen: true }
        : { ...state, todosMonitorOpen: false };
    }
    case 'toggleQueuePanel': {
      const opening = !state.queuePanelOpen;
      return opening
        ? { ...state, ...closePanels(state), queuePanelOpen: true }
        : { ...state, queuePanelOpen: false };
    }
    case 'toggleProcessList': {
      const opening = !state.processListOpen;
      return opening
        ? { ...state, ...closePanels(state), processListOpen: true }
        : { ...state, processListOpen: false };
    }
    case 'toggleCronMonitor': {
      const opening = !state.cronMonitorOpen;
      return opening
        ? { ...state, ...closePanels(state), cronMonitorOpen: true }
        : { ...state, cronMonitorOpen: false };
    }
    case 'togglePlanPanel': {
      const opening = !state.planPanelOpen;
      return opening
        ? { ...state, ...closePanels(state), planPanelOpen: true }
        : { ...state, planPanelOpen: false };
    }
    case 'closeAllPanels':
      return { ...state, ...closePanels(state), sidebarFocused: false };
    case 'toggleSidebarFocus':
      // Returning to chat should not lose the place in the sidebar.
      return state.sidebarFocused
        ? { ...state, sidebarFocused: false, sidebarOverflowSelection: undefined }
        : { ...state, sidebarFocused: true };
    case 'sidebarOverflowSelect':
      if (!state.sidebarFocused) return state;
      return {
        ...state,
        sidebarOverflowSelection: action.activate ? undefined : action.panel,
        sidebarPromotedPanel: action.activate ? action.panel : state.sidebarPromotedPanel,
        sidebarScrollOffset: action.activate ? 0 : state.sidebarScrollOffset,
      };
    case 'sidebarMeasureScroll': {
      const maxScroll = action.maxScroll;
      if (!Number.isFinite(maxScroll) || maxScroll < 0 || state.sidebarMaxScroll === maxScroll) {
        return state;
      }
      return {
        ...state,
        sidebarMaxScroll: maxScroll,
        sidebarScrollOffset: Math.min(maxScroll, state.sidebarScrollOffset),
      };
    }
    case 'sidebarScroll': {
      // Dynamic upper clamp: estimate the sidebar content height from the
      // current state so the user can't scroll past the end into blank space.
      // The caller passes viewportHeight (terminal height minus sidebar
      // border+padding) when available; falls back to 20.
      //
      // The caller may also pass:
      //   - sidebarTwinRowCount: rows occupied by routed twin panels mounted
      //     above SidebarContent (Todos/Plan/Kanban/etc.). Subtracted from
      //     viewportHeight so the clamp matches the actual viewport the user
      //     can scroll through. Defaults to 0 when omitted (no twins mounted)
      //     so existing call sites stay correct.
      //   - effectiveSwarmOnSidebar: whether the swarm panel is on the
      //     sidebar using the effective source (picker draft when open,
      //     persisted liveSettings otherwise — see app-view.tsx). When
      //     provided, overrides the picker-draft-only swarmMode read inside
      //     computeMaxSidebarScroll so a config-only 'sidebar' swarm mode
      //     (no recent picker open) gets the mission-queue reservation.
      const rawViewport = action.viewportHeight ?? 20;
      const safeViewport = Number.isFinite(rawViewport) ? rawViewport : 20;
      const rawTwin = action.sidebarTwinRowCount ?? 0;
      const safeTwin = Number.isFinite(rawTwin) ? rawTwin : 0;
      const adjustedViewportHeight = safeViewport - safeTwin;
      const rawMaxScroll =
        state.sidebarMaxScroll ??
        computeMaxSidebarScroll(
          state,
          Math.max(1, adjustedViewportHeight),
          action.effectiveSwarmOnSidebar,
        );
      const maxScroll = Number.isFinite(rawMaxScroll) ? Math.max(0, rawMaxScroll) : 0;
      const delta = Number.isFinite(action.delta) ? action.delta : 0;
      const baseOffset = Number.isFinite(state.sidebarScrollOffset) ? state.sidebarScrollOffset : 0;
      return {
        ...state,
        sidebarScrollOffset: Math.min(maxScroll, Math.max(0, baseOffset + delta)),
      };
    }
    case 'sidebarScrollReset':
      return { ...state, sidebarScrollOffset: 0 };
    case 'sidebarScrollSet': {
      // Absolute jump (scrollbar press/drag scrub). Same clamp pipeline as
      // the relative `sidebarScroll` case above — see its comment for the
      // semantics of viewportHeight / sidebarTwinRowCount /
      // effectiveSwarmOnSidebar.
      const adjustedViewportHeight =
        (action.viewportHeight ?? 20) - (action.sidebarTwinRowCount ?? 0);
      const maxScroll =
        state.sidebarMaxScroll ??
        computeMaxSidebarScroll(
          state,
          Math.max(1, adjustedViewportHeight),
          action.effectiveSwarmOnSidebar,
        );
      return {
        ...state,
        sidebarScrollOffset: Math.min(maxScroll, Math.max(0, action.offset)),
      };
    }
    case 'toggleKanbanPanel': {
      const opening = !state.kanbanPanelOpen;
      return opening
        ? { ...state, ...closePanels(state), kanbanPanelOpen: true }
        : { ...state, kanbanPanelOpen: false };
    }
    case 'toggleGoalPanel': {
      const opening = !state.goalPanelOpen;
      return opening
        ? { ...state, ...closePanels(state), goalPanelOpen: true }
        : { ...state, goalPanelOpen: false };
    }
    case 'toggleContextPanel': {
      const opening = !state.contextPanelOpen;
      return opening
        ? { ...state, ...closePanels(state), contextPanelOpen: true }
        : { ...state, contextPanelOpen: false };
    }
    case 'toggleConnectionsPanel': {
      const opening = !state.connectionsPanelOpen;
      return opening
        ? { ...state, ...closePanels(state), connectionsPanelOpen: true }
        : { ...state, connectionsPanelOpen: false };
    }
    case 'checkpointReceived': {
      // A prompt sent after a rewind to index N is checkpointed as N again.
      // The newer one describes the prompt now at N; keeping the first showed
      // the rewound prompt's preview for it.
      const existing = state.checkpoints.findIndex((c) => c.promptIndex === action.cp.promptIndex);
      if (existing >= 0) {
        const held = state.checkpoints[existing];
        // A resume replays checkpoints the list already has; nothing to redraw.
        if (held?.ts === action.cp.ts && held.promptPreview === action.cp.promptPreview) {
          return state;
        }
        const checkpoints = [...state.checkpoints];
        checkpoints[existing] = action.cp;
        return { ...state, checkpoints };
      }
      return { ...state, checkpoints: retainCheckpoints([...state.checkpoints, action.cp]) };
    }
    case 'rewindOverlayOpen': {
      const last = state.checkpoints.length - 1;
      const selected =
        action.selected !== undefined && action.selected >= 0 && action.selected <= last
          ? action.selected
          : last;
      return { ...state, rewindOverlay: { checkpoints: state.checkpoints, selected } };
    }
    case 'checkpointFork':
      return { ...state, rewindOverlay: null, forkRequest: { promptIndex: action.promptIndex } };
    case 'forkRequestDone':
      return { ...state, forkRequest: null };
    case 'resumeRequest':
      return {
        ...state,
        resumeRequest: { sessionId: action.sessionId, label: action.label },
      };
    case 'resumeRequestDone':
      return { ...state, resumeRequest: null };
    case 'rewindOverlayClose':
      return { ...state, rewindOverlay: null };
    case 'rewindOverlayMove': {
      if (!state.rewindOverlay) return state;
      const len = state.rewindOverlay.checkpoints.length;
      if (len === 0) return { ...state, rewindOverlay: null };
      const selected = Math.max(0, Math.min(len - 1, state.rewindOverlay.selected + action.delta));
      return { ...state, rewindOverlay: { ...state.rewindOverlay, selected } };
    }
    case 'sessionRewound':
      return {
        ...state,
        checkpoints: state.checkpoints.filter((c) => c.promptIndex <= action.toPromptIndex),
        rewindOverlay: null,
      };
    case 'eternalStage':
      return { ...state, eternalStage: action.stage };
    case 'goalSummary':
      return { ...state, goalSummary: action.summary };
    case 'goalRunInit':
      return {
        ...state,
        goalRun: {
          title: action.title,
          phases: {},
          runningPhaseIds: [],
          elapsedMs: 0,
          monitorOpen: false,
        },
      };
    case 'goalRunPhaseUpdate': {
      const existing = state.goalRun ?? {
        title: 'Goal',
        phases: {},
        runningPhaseIds: [],
        elapsedMs: 0,
        monitorOpen: false,
      };
      const previous = existing.phases[action.phaseId];
      // Phase events cross process and version boundaries; one without a name
      // must not blank the row, and a nameless row crashed PhasePanel (#373).
      const name =
        typeof action.name === 'string' && action.name
          ? action.name
          : (previous?.name ?? action.phaseId);
      return {
        ...state,
        goalRun: {
          ...existing,
          phases: {
            ...existing.phases,
            [action.phaseId]: {
              name,
              status: action.status,
              completedTasks: action.completedTasks,
              totalTasks: action.totalTasks,
              startedAt: action.startedAt,
              activeTasks: previous?.activeTasks,
            },
          },
        },
      };
    }
    case 'goalRunTaskActive': {
      if (!state.goalRun) return state;
      const phase = state.goalRun.phases[action.phaseId];
      if (!phase) return state;
      const without = (phase.activeTasks ?? []).filter((t) => t.taskId !== action.taskId);
      const activeTasks = action.active
        ? [...without, { taskId: action.taskId, title: action.title, agent: action.agent }]
        : without;
      return {
        ...state,
        goalRun: {
          ...state.goalRun,
          phases: {
            ...state.goalRun.phases,
            [action.phaseId]: { ...phase, activeTasks },
          },
        },
      };
    }
    case 'goalRunTaskCompleted': {
      if (!state.goalRun) return state;
      const phase = state.goalRun.phases[action.phaseId];
      if (!phase) return state;
      // The completed-count arithmetic lives here (not in the event handler)
      // so same-tick completion batches each increment: the reducer applies
      // every action against its own latest state.
      const activeTasks = (phase.activeTasks ?? []).filter((t) => t.taskId !== action.taskId);
      return {
        ...state,
        goalRun: {
          ...state.goalRun,
          phases: {
            ...state.goalRun.phases,
            [action.phaseId]: { ...phase, completedTasks: phase.completedTasks + 1, activeTasks },
          },
        },
      };
    }
    case 'goalRunPhaseStatus': {
      if (!state.goalRun) return state;
      const phase = state.goalRun.phases[action.phaseId];
      if (!phase || phase.status === action.status) return state;
      return {
        ...state,
        goalRun: {
          ...state.goalRun,
          phases: {
            ...state.goalRun.phases,
            [action.phaseId]: { ...phase, status: action.status },
          },
        },
      };
    }
    case 'goalRunTaskAgent': {
      if (!state.goalRun) return state;
      const phase = state.goalRun.phases[action.phaseId];
      if (!phase) return state;
      const tasks = phase.activeTasks ?? [];
      const idx = tasks.findIndex((t) => t.taskId === action.taskId);
      const current = idx === -1 ? undefined : tasks[idx];
      if (!current) return state;
      // Updated in place here (not in the event handler) so a taskAssigned
      // arriving in the same tick as its taskStarted still lands: the reducer
      // applies every action against its own latest state.
      const activeTasks = tasks.slice();
      activeTasks[idx] = { ...current, agent: action.agent };
      return {
        ...state,
        goalRun: {
          ...state.goalRun,
          phases: {
            ...state.goalRun.phases,
            [action.phaseId]: { ...phase, activeTasks },
          },
        },
      };
    }
    case 'goalRunRunningPhases':
      return state.goalRun
        ? { ...state, goalRun: { ...state.goalRun, runningPhaseIds: action.phaseIds } }
        : state;
    case 'goalRunElapsed':
      return state.goalRun
        ? { ...state, goalRun: { ...state.goalRun, elapsedMs: action.ms } }
        : state;
    case 'goalRunMonitorToggle': {
      if (!state.goalRun) return state;
      const opening = !state.goalRun.monitorOpen;
      return opening
        ? { ...state, ...closePanels(state), goalRun: { ...state.goalRun, monitorOpen: true } }
        : { ...state, goalRun: { ...state.goalRun, monitorOpen: false } };
    }
    case 'goalRunReset':
      return { ...state, goalRun: null };
    case 'sddBoardSnapshot': {
      const monitorOpen = state.sddBoard?.monitorOpen ?? false;
      const prevFocus = state.sddBoard?.focusColumn;
      const focusColumn =
        typeof prevFocus === 'number' &&
        prevFocus >= 0 &&
        prevFocus < action.snapshot.columns.length
          ? prevFocus
          : undefined;
      return { ...state, sddBoard: { snapshot: action.snapshot, monitorOpen, focusColumn } };
    }
    case 'toggleSddBoardMonitor': {
      if (!state.sddBoard) return state;
      const opening = !state.sddBoard.monitorOpen;
      return opening
        ? { ...state, ...closePanels(state), sddBoard: { ...state.sddBoard, monitorOpen: true } }
        : {
            ...state,
            sddBoard: { ...state.sddBoard, monitorOpen: false, focusColumn: undefined },
          };
    }
    case 'sddBoardFocusNext': {
      if (!state.sddBoard?.monitorOpen) return state;
      const max = state.sddBoard.snapshot.columns.length - 1;
      if (max < 0) return state;
      const current = state.sddBoard.focusColumn;
      const next = typeof current === 'number' ? Math.min(max, current + 1) : 0;
      return { ...state, sddBoard: { ...state.sddBoard, focusColumn: next } };
    }
    case 'sddBoardFocusPrev': {
      if (!state.sddBoard?.monitorOpen) return state;
      const current = state.sddBoard.focusColumn;
      if (typeof current !== 'number') return state;
      const next = current <= 0 ? undefined : current - 1;
      return { ...state, sddBoard: { ...state.sddBoard, focusColumn: next } };
    }
    case 'worktreeUpsert': {
      const prev = state.worktrees[action.handleId];
      const merged: WorktreeRow & { baseBranch?: string | undefined } = {
        branch: '',
        ownerLabel: '',
        status: 'active',
        insertions: 0,
        deletions: 0,
        files: 0,
        allocatedAt: Date.now(),
        ...prev,
        ...action.row,
      };
      return {
        ...state,
        worktrees: { ...state.worktrees, [action.handleId]: merged },
        worktreeBase: action.baseBranch ?? state.worktreeBase,
      };
    }
    case 'worktreeRemove': {
      if (!state.worktrees[action.handleId]) return state;
      const next = { ...state.worktrees };
      delete next[action.handleId];
      return { ...state, worktrees: next };
    }
    case 'worktreeTimelineEvent': {
      const log = [...state.worktreeTimeline, action.event];
      return {
        ...state,
        worktreeTimeline:
          log.length > MAX_WORKTREE_TIMELINE_EVENTS
            ? log.slice(-MAX_WORKTREE_TIMELINE_EVENTS)
            : log,
      };
    }
    case 'toggleWorktreeMonitor': {
      const opening = !state.worktreeMonitorOpen;
      return opening
        ? { ...state, ...closePanels(state), worktreeMonitorOpen: true }
        : { ...state, worktreeMonitorOpen: false };
    }
    default:
      void (action satisfies never);
      return state;
  }
}
