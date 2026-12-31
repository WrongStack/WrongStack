import type { TodoItem } from '@wrongstack/core/agent';
import type React from 'react';
import { useState } from 'react';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { glyphs } from '../ui-glyphs.js';
import {
  EmptyPanelState,
  MonitorShell,
  panelWindow,
  usePanelInput as useInput,
  useMonitorSize,
} from './monitor-shell.js';
import { checklistLabels, ChecklistRow } from './checklist-row.js';
import { PanelHint } from './panel-chrome.js';
import { displayWidth } from '../terminal-width.js';

/**
 * Full-screen Todos monitor overlay (F6 to open, F6 to close).
 * Surfaces the live agent.ctx.todos board — compact status-bar chips
 * aren't enough when the board has 10+ items. Mirrors the bordered-
 * panel look of the fleet/agents/worktree monitors so it sits naturally
 * in the bottom region.
 */
export function TodosMonitor({ todos }: { todos: TodoItem[] }): React.ReactElement {
  const size = useMonitorSize();

  const [focusedId, setFocusedId] = useState<TodoItem['id']>();
  const ordered = todos
    .map((todo, index) => ({
      todo,
      number: index + 1,
      rank: todo.status === 'in_progress' ? 0 : todo.status === 'pending' ? 1 : 2,
    }))
    .sort((a, b) => a.rank - b.rank);
  const selected = Math.max(
    0,
    ordered.findIndex(({ todo }) => todo.id === focusedId),
  );
  useInput((_input, key) => {
    if (key.ctrl || key.meta || (!key.upArrow && !key.downArrow)) return;
    setFocusedId((id) => {
      const current = Math.max(
        0,
        ordered.findIndex(({ todo }) => todo.id === id),
      );
      const next = Math.min(ordered.length - 1, Math.max(0, current + (key.upArrow ? -1 : 1)));
      return ordered[next]?.todo.id;
    });
  });
  const done = ordered.filter((row) => row.rank === 2).length;
  const active = ordered.filter((row) => row.rank === 0).length;
  const pending = todos.length - done - active;
  const width = size.contentWidth;
  const bodyRows = Math.max(1, size.rows - 4 - Number(size.rows >= 18));
  const expand = bodyRows >= 4;
  const rows = bodyRows - Number(expand);
  const twoCols = size.columns >= 104 && todos.length > rows;
  const colWidth = twoCols ? Math.floor((width - 3) / 2) : width;
  const capacity = rows * (twoCols ? 2 : 1);
  const window = panelWindow(ordered.length, selected, capacity);
  const visible = ordered.slice(window.start, window.end);
  const mid = twoCols ? Math.ceil(visible.length / 2) : visible.length;
  const digits = String(todos.length).length;
  const labels = checklistLabels(
    visible.map(({ todo }) =>
      todo.status === 'in_progress' && todo.activeForm ? todo.activeForm : todo.content,
    ),
    colWidth,
    selected - window.start,
    digits,
  );
  const renderRow = ({ todo, number }: (typeof ordered)[number], index: number) => (
    <ChecklistRow
      key={todo.id}
      number={String(number).padStart(digits)}
      status={todo.status}
      selected={window.start + index === selected}
      width={colWidth}
      expand={expand}
      label={labels[index]!}
    />
  );
  const progress = done + '/' + todos.length + ' done';
  const running = active ? progress + ' · ' + active + ' active' : progress;
  const summary = [running, pending && pending + ' pending'].filter(Boolean).join(' · ');
  const overflow = [window.above && '↑' + window.above, window.below && '↓' + window.below]
    .filter(Boolean)
    .join(' ');
  const controls = [overflow, todos.length > 1 && '↑↓ inspect', 'F6/Esc close']
    .filter(Boolean)
    .join(' · ');
  return (
    <MonitorShell
      accent={theme.accent}
      icon={glyphs.task}
      title="TODOS"
      kicker={todos.length ? 'PROGRESS' : undefined}
      right={
        todos.length ? (
          <Text
            color={done === todos.length ? theme.success : theme.textSecondary}
            wrap="truncate-end"
          >
            {[summary, running].find((text) => displayWidth(text) <= width - 10) ?? progress}
          </Text>
        ) : null
      }
      footer={
        <PanelHint width={width}>
          {displayWidth(controls) <= width ? controls : overflow + ' · ↑↓ · Esc'}
        </PanelHint>
      }
    >
      {todos.length === 0 ? (
        <EmptyPanelState
          icon="◇"
          title="Board is clear"
          detail="Todos will appear as the agent plans work."
          accent={theme.accent}
        />
      ) : twoCols ? (
        <Box gap={3}>
          <Box flexDirection="column" width={colWidth}>
            {visible.slice(0, mid).map(renderRow)}
          </Box>
          <Box flexDirection="column" width={colWidth}>
            {visible.slice(mid).map((row, i) => renderRow(row, mid + i))}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="column">{visible.map(renderRow)}</Box>
      )}
    </MonitorShell>
  );
}
