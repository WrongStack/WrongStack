import { PanelHint, panelChrome, panelFocus, PanelTitle } from './panel-chrome.js';
import type { WorkflowTag } from '@wrongstack/contracts/types/workflow-tags';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import type { WorkflowTagPickerView } from '../hooks/use-workflow-tag-picker.js';
import { Box, Text } from '../ink.js';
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
      borderColor={panelChrome.border}
      paddingX={1}
    >
      <PanelTitle selected={selected} total={tags.length}>
        Workflow tags
      </PanelTitle>
      {tags.slice(start, start + visible).map((value, index) => (
        <Text key={value} {...panelFocus(start + index === selected)} wrap="truncate-end">
          {start + index === selected ? '› ' : '  '}
          {value} {descriptions[value]}
        </Text>
      ))}
      <PanelHint width={viewport.columns - 4}>↑↓ · Enter/Tab insert · Esc</PanelHint>
    </Box>
  );
}
