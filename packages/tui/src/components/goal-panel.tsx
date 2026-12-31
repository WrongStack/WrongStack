import type React from 'react';
import { useEffect, useState } from 'react';
import type { GoalSummary } from '../app-state.js';
import { Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  truncatePanelText,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';
import { checklistLabels, ChecklistRow, deliverableState } from './checklist-row.js';
import { PanelHint } from './panel-chrome.js';
import { displayWidth } from '../terminal-width.js';
import { fmtPct } from './status-bar-format.js';

export interface GoalPanelProps {
  goal: GoalSummary;
  /** Start the AutonomousCoordinator with the given goal text. */
  onCoordinatorStart?: ((goal: string) => void) | undefined;
  /** Stop the AutonomousCoordinator. */
  onCoordinatorStop?: (() => void) | undefined;
  /** Whether the coordinator is currently running. */
  coordinatorRunning?: boolean | undefined;
}

/**
 * Full-screen overlay showing the current goal, deliverables checklist,
 * and progress bar. Opened with F9.
 */
export function GoalPanel({
  goal,
  onCoordinatorStart,
  onCoordinatorStop,
  coordinatorRunning,
}: GoalPanelProps): React.ReactElement {
  const size = useMonitorSize();

  const [selectedDeliverable, setSelectedDeliverable] = useState(0);
  const deliverableCount = goal?.deliverables?.length ?? 0;
  useEffect(() => {
    setSelectedDeliverable((value) => Math.min(value, Math.max(0, deliverableCount - 1)));
  }, [deliverableCount]);
  // Keyboard shortcuts for coordinator control (called before early returns so hooks always fire)
  const shortcutsEnabled = usePanelShortcutsEnabled();
  useInput((input, key) => {
    if (key.ctrl || key.meta) return;
    if (shortcutsEnabled && (input === 'c' || input === 'C')) {
      if (onCoordinatorStart && goal?.goalState === 'active' && !coordinatorRunning) {
        const goalText = goal.refinedGoal || goal.goal;
        onCoordinatorStart(goalText);
      }
    }
    if (shortcutsEnabled && input === 'S') {
      if (onCoordinatorStop && coordinatorRunning) {
        onCoordinatorStop();
      }
    }
    if (key.upArrow) {
      setSelectedDeliverable((value) => Math.max(0, value - 1));
    } else if (key.downArrow) {
      setSelectedDeliverable((value) => Math.min(Math.max(0, deliverableCount - 1), value + 1));
    }
  });

  const width = size.contentWidth;
  const bodyRows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const stop = shortcutsEnabled && coordinatorRunning && onCoordinatorStop;
  const start =
    shortcutsEnabled && !coordinatorRunning && onCoordinatorStart && goal?.goalState === 'active';
  const action = stop ? 'S stop coordinator' : start ? 'C start coordinator' : '';
  const keys = [deliverableCount > 1 && '↑↓ select', action, 'F9/Esc close']
    .filter(Boolean)
    .join(' · ');
  const compactKeys = [deliverableCount > 1 && '↑↓', action, 'Esc'].filter(Boolean).join('  ');
  const footer =
    displayWidth(keys) <= width
      ? keys
      : displayWidth(compactKeys) <= width
        ? compactKeys
        : action
          ? action + ' · Esc'
          : '↑↓ · Esc';
  if (!goal) {
    return (
      <MonitorShell
        accent={theme.brand}
        icon={glyphs.goal}
        title="GOAL"
        footer={<PanelHint width={width}>{footer}</PanelHint>}
      >
        <EmptyPanelState
          icon="◇"
          title="No mission set"
          detail="Use /goal set <mission> to define the outcome."
          accent={theme.brand}
        />
      </MonitorShell>
    );
  }
  const stateColor =
    goal.goalState === 'paused'
      ? theme.warn
      : goal.goalState === 'abandoned'
        ? theme.error
        : theme.success;
  const progress =
    typeof goal.progress === 'number' && Number.isFinite(goal.progress)
      ? fmtPct(goal.progress)
      : '';
  const state = [goal.goalState.toUpperCase(), progress].filter(Boolean).join(' · ');
  const coordinator = coordinatorRunning ? 'coordinator running' : '';
  const full = [state, goal.progressTrend, coordinator].filter(Boolean).join(' · ');
  const title = width >= 55 ? 'GOAL · MISSION' : 'GOAL';
  const summary = displayWidth(full) <= width - displayWidth(title) - 5 ? full : state;
  const deliverables = (goal.deliverables ?? []).map(deliverableState);
  const completed = deliverables.filter((d) => d.done).length;
  const showOriginal = Boolean(
    bodyRows >= 12 && goal.refinedGoal && goal.refinedGoal !== goal.goal,
  );
  const showNote = Boolean(bodyRows >= 7 && goal.progressNote);
  const showActivity = bodyRows >= 10;
  const showHeading = bodyRows >= 3;
  const available = Math.max(
    1,
    bodyRows -
      1 -
      Number(showHeading) -
      Number(showOriginal) -
      Number(showNote) -
      Number(showActivity),
  );
  const expand = available >= 2;
  const reserveOverflow = available >= 3 && deliverableCount > available - Number(expand);
  const limit = Math.max(1, available - Number(expand) - Number(reserveOverflow));
  const focus = Math.min(selectedDeliverable, Math.max(0, deliverableCount - 1));
  const window = panelWindow(deliverableCount, focus, limit);
  const visible = deliverables.slice(window.start, window.end);
  const labels = checklistLabels(
    visible.map((item) => item.label),
    width,
    focus - window.start,
  );
  const overflow = [
    window.above && '↑ ' + window.above + ' earlier',
    window.below && '↓ ' + window.below + ' later',
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <MonitorShell
      accent={theme.brand}
      icon={glyphs.goal}
      title={title}
      right={
        <Text color={stateColor} bold wrap="truncate-end">
          {summary}
        </Text>
      }
      footer={<PanelHint width={width}>{footer}</PanelHint>}
    >
      <Text bold color={theme.textPrimary} wrap="truncate-end">
        {truncatePanelText(goal.refinedGoal || goal.goal, width)}
      </Text>
      {showOriginal ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          Original · {truncatePanelText(goal.goal, width - 11)}
        </Text>
      ) : null}
      {showNote ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          {truncatePanelText(goal.progressNote ?? '', width)}
        </Text>
      ) : null}
      {deliverableCount > 0 && bodyRows >= 2 ? (
        <>
          {showHeading ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              DELIVERABLES {completed}/{deliverableCount}
              {!reserveOverflow && overflow
                ? ' · ' +
                  (window.above ? '↑' + window.above : '') +
                  (window.below ? ' ↓' + window.below : '')
                : ''}
            </Text>
          ) : null}
          {visible.map((item, i) => (
            <ChecklistRow
              key={window.start + i}
              label={labels[i]!}
              status={item.done ? 'completed' : 'pending'}
              width={width}
              selected={window.start + i === focus}
              expand={expand}
            />
          ))}
          {reserveOverflow && overflow ? (
            <Text color={theme.textMuted} wrap="truncate-end">
              {overflow}
            </Text>
          ) : null}
        </>
      ) : null}
      {showActivity ? (
        <Text color={theme.textMuted} wrap="truncate-end">
          {goal.iterations} {goal.iterations === 1 ? 'iteration' : 'iterations'}
          {goal.lastTask ? ' · Last: ' + truncatePanelText(goal.lastTask, width) : ''}
        </Text>
      ) : null}
    </MonitorShell>
  );
}
