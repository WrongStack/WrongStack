/** F11 — project-level AutonomousCoordinator monitor. */

import type React from 'react';
import { useState } from 'react';
import type { State } from '../app-state.js';
import { Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  usePanelInput as useInput,
  useMonitorSize,
  usePanelShortcutsEnabled,
} from './monitor-shell.js';
import { displayWidth, padDisplayEnd } from '../terminal-width.js';
import { fitPanelPhrase, fitPanelId, panelFocus, PanelHint } from './panel-chrome.js';

interface CoordinatorPanelProps {
  coordinator: State['coordinator'];
  /** 1s clock tick so elapsed times stay live. */
  nowTick: number;
  /** Called when the user presses Esc or q to close the panel. */
  onClose: () => void;
}

const taskRank = { failed: 0, running: 1, pending: 2, done: 3 };

function statusColor(status: string) {
  switch (status) {
    case 'deadlock':
    case 'failed':
      return theme.error;
    case 'running':
    case 'paused':
      return theme.warn;
    case 'completed':
    case 'done':
    case 'knowledge':
      return theme.success;
    case 'active':
    case 'task':
      return theme.accent;
    default:
      return theme.textMuted;
  }
}

function fmtElapsed(at: number, nowTick: number): string {
  const seconds = Math.max(0, Math.floor((nowTick - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h`;
}

export function CoordinatorPanel({
  coordinator,
  nowTick,
  onClose,
}: CoordinatorPanelProps): React.ReactElement {
  const size = useMonitorSize();
  const [goalId, setGoalId] = useState<string>();
  const [page, setPage] = useState(0);
  const { goals, timeline, knowledgeCount, healthy } = coordinator;
  const width = size.contentWidth;
  const rows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const indexOf = (id?: string) =>
    Math.max(
      0,
      goals.findIndex((goal) => goal.id === id),
    );
  const selectedGoal = indexOf(goalId);
  const selected = goals[selectedGoal];
  const tasks = [...(selected?.tasks ?? [])].sort(
    (a, b) => taskRank[a.status] - taskRank[b.status],
  );
  const goalLimit = Math.max(1, Math.min(5, tasks.length ? Math.floor(rows / 3) : rows));
  const goalWindow = panelWindow(goals.length, selectedGoal, goalLimit);
  const visibleGoals = goals.slice(goalWindow.start, goalWindow.end);
  const remaining = rows - visibleGoals.length;
  const taskHeading = tasks.length > 0 && remaining >= 3;
  const available = Math.max(1, remaining - Number(taskHeading));
  const taskLimit = Math.max(
    1,
    Math.min(6, available - Number(timeline.length > 0 && available >= 4)),
  );
  const lastPage = Math.max(0, Math.ceil(tasks.length / taskLimit) - 1);
  const start = Math.min(page, lastPage) * taskLimit;
  const visibleTasks = remaining ? tasks.slice(start, start + taskLimit) : [];
  const activityRows = Math.max(0, remaining - visibleTasks.length - Number(taskHeading));
  const activityTitle = activityRows >= 3;
  const activity = timeline.slice(0, Math.min(5, activityRows - Number(activityTitle)));
  const shortcutsEnabled = usePanelShortcutsEnabled();
  useInput((input, key) => {
    if (key.ctrl || key.meta) return;
    if (shortcutsEnabled && input.toLowerCase() === 'q') onClose();
    else if (key.upArrow || key.downArrow) {
      setGoalId(
        (id) =>
          goals[Math.max(0, Math.min(goals.length - 1, indexOf(id) + (key.upArrow ? -1 : 1)))]?.id,
      );
      setPage(0);
    } else if (key.pageUp || key.pageDown) {
      setPage((value) =>
        Math.max(0, Math.min(lastPage, Math.min(value, lastPage) + (key.pageUp ? -1 : 1))),
      );
    }
  });

  const state = healthy ? 'CONNECTED' : 'OFFLINE';
  const position = goals.length > 1 ? selectedGoal + 1 + '/' + goals.length + ' goals' : '';
  const summary = [state, position, knowledgeCount && knowledgeCount + ' shared facts']
    .filter(Boolean)
    .join(' · ');
  const keys = [goals.length > 1 && '↑↓ goal', lastPage > 0 && 'PgUp/Dn tasks', 'F11/Esc close']
    .filter(Boolean)
    .join(' · ');
  const shortKeys = [goals.length > 1 && '↑↓', lastPage > 0 && 'PgUp/Dn tasks', 'Esc']
    .filter(Boolean)
    .join(' · ');
  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.auto}
      title="COORDINATOR"
      right={
        <Text color={healthy ? theme.success : theme.error} wrap="truncate-end">
          {[summary, [state, position].filter(Boolean).join(' · '), state].find(
            (value) => displayWidth(value) <= width - 16,
          )}
        </Text>
      }
      footer={<PanelHint width={width}>{displayWidth(keys) <= width ? keys : shortKeys}</PanelHint>}
    >
      {!goals.length && !timeline.length ? (
        <EmptyPanelState
          icon="◇"
          title="No coordinated goals"
          detail="Shared goals and tasks will appear here."
          accent={theme.accent}
        />
      ) : null}
      {visibleGoals.map((goal, index) => {
        const focused = goalWindow.start + index === selectedGoal;
        const done = goal.tasks.filter((task) => task.status === 'done').length;
        const value = goal.progress;
        const pct =
          typeof value === 'number' && Number.isFinite(value)
            ? Math.round(Math.max(0, Math.min(100, value > 1 ? value : value * 100))) + '%'
            : '';
        const progress = pct || (goal.tasks.length ? done + '/' + goal.tasks.length : '');
        const tail = [goal.status, progress].filter(Boolean).join(' ');
        const room = Math.max(1, width - 4 - displayWidth(tail));
        return (
          <Text key={goal.id} wrap="truncate-end" {...panelFocus(focused)}>
            <Text bold={focused} color={focused ? theme.accent : theme.textSecondary}>
              {focused ? '› ' : '  '}
              {padDisplayEnd(fitPanelPhrase(goal.title || '(unnamed goal)', room), room)}
            </Text>
            <Text color={statusColor(goal.status)}>{'  ' + tail}</Text>
          </Text>
        );
      })}
      {taskHeading ? (
        <Text color={theme.textMuted} bold wrap="truncate-end">
          TASKS{' '}
          {lastPage
            ? start + 1 + '–' + (start + visibleTasks.length) + '/' + tasks.length
            : tasks.length}
        </Text>
      ) : null}
      {visibleTasks.map((task) => {
        const who = task.assignedTo
          ? fitPanelId(task.assignedTo, Math.min(18, Math.floor(width * 0.26)))
          : '';
        const room = Math.max(1, width - 9 - (who ? displayWidth(who) + 2 : 0));
        return (
          <Text key={task.id} wrap="truncate-end">
            <Text color={statusColor(task.status)}>{task.status.padEnd(9)}</Text>
            <Text color={task.status === 'done' ? theme.textMuted : theme.textPrimary}>
              {padDisplayEnd(fitPanelPhrase(task.title, room), room)}
            </Text>
            {who ? <Text color={theme.textSecondary}>{'  ' + who}</Text> : null}
          </Text>
        );
      })}
      {activityTitle && activity.length ? (
        <Text color={theme.textMuted} bold>
          RECENT ACTIVITY
        </Text>
      ) : null}
      {activity.map((entry, i) => {
        const age = fmtElapsed(entry.at, nowTick);
        const text =
          entry.kind === 'deadlock' && !/deadlock/i.test(entry.text)
            ? 'Deadlock · ' + entry.text
            : entry.text;
        const room = Math.max(1, width - displayWidth(age) - 2);
        return (
          <Text key={entry.at + '-' + i} wrap="truncate-end">
            <Text color={statusColor(entry.kind)}>
              {padDisplayEnd(fitPanelPhrase(text, room), room)}
            </Text>
            <Text color={theme.textMuted}>{'  ' + age}</Text>
          </Text>
        );
      })}
    </MonitorShell>
  );
}
