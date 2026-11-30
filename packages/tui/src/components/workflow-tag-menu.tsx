import type { WorkflowTag } from '@wrongstack/contracts/types/workflow-tags';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import type { WorkflowTagPickerView } from '../hooks/use-workflow-tag-picker.js';
import { Box, Text } from '../ink.js';
import { theme } from '../theme.js';
import { CompactPicker } from './compact-picker.js';
import { pickerViewport } from './picker-viewport.js';

const descriptions: Record<WorkflowTag, string> = {
  ':subagents:': 'Delegate to subagents',
  ':solo:': 'Work solo',
  ':plan:': 'Record a plan',
  ':kanban:': 'Track in project Kanban',
};

export function WorkflowTagMenu({
  tags,
  selected,
  columns,
  maxRows,
}: WorkflowTagPickerView & {
  columns: number;
  maxRows: number;
}) {
  useActiveTheme();
  const viewport = pickerViewport({ columns, rows: maxRows }, { reservedRows: 0 });
  const tag = tags[selected];
  if (viewport.compact) {
    return (
      <CompactPicker
        label={tag}
        emptyLabel="Workflow tags"
        position={`${selected + 1}/${tags.length}`}
        columns={viewport.columns}
        rows={viewport.rows}
        context={tag ? descriptions[tag] : undefined}
        action="insert"
      />
    );
  }
  const visible = Math.min(tags.length, viewport.rows - 4);
  const start = Math.max(0, selected - visible + 1);
  return (
    <Box
      flexDirection="column"
      width={viewport.columns}
      borderStyle="round"
      borderColor={theme.borderActive}
      paddingX={1}
    >
      <Text bold color={theme.accent}>
        Workflow tags
      </Text>
      {tags.slice(start, start + visible).map((value, index) => (
        <Text key={value} inverse={start + index === selected} wrap="truncate-end">
          {start + index === selected ? '› ' : '  '}
          {value} {descriptions[value]}
        </Text>
      ))}
      <Text color={theme.textSecondary} wrap="truncate-end">
        ↑↓ · Enter/Tab insert · Esc
      </Text>
    </Box>
  );
}
