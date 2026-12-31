import { Box, Text } from '../ink.js';
import { displayWidth, sanitizeTerminalText, truncateDisplay } from '../terminal-width.js';
import { theme } from '../theme.js';
import { fitPanelId, panelFocus, panelIcons } from './panel-chrome.js';

// Only a leading completion marker has meaning. Keep literal markers inside the task.
const donePrefix = /^(?:\[[x✓]\]|✅|\(done\))\s*/iu;

export function deliverableState(value: string) {
  const done = donePrefix.test(value);
  return { done, label: value.replace(done ? donePrefix : /^\[ \]\s*/u, '') };
}

/** Keep the selection verbatim. Collapse shared words only when clipping
 * would otherwise make distinct rows look identical. */
export function checklistLabels(
  labels: string[],
  width: number,
  focus: number,
  digits = 0,
): string[] {
  const room = Math.max(1, width - (panelIcons ? 4 : 6) - (digits ? digits + 2 : 0));
  const groups = new Map<string, number[]>();
  const result = labels.map((label, i) => {
    const text = sanitizeTerminalText(label).replace(/\s+/gu, ' ').trim();
    const prefix = truncateDisplay(text, room);
    const group = groups.get(prefix);
    if (group) group.push(i);
    else groups.set(prefix, [i]);
    return text;
  });
  for (const indices of groups.values()) {
    if (indices.length < 2) continue;
    const first = result[indices[0]!]!;
    let shared = first.length;
    for (const i of indices) {
      const other = result[i]!;
      let n = 0;
      while (n < shared && first[n] === other[n]) n++;
      shared = n;
    }
    const cut = first.lastIndexOf(' ', shared - 1) + 1;
    if (shared === first.length && indices.every((i) => result[i] === first)) continue;
    for (const i of indices) {
      if (i === focus) continue;
      const text = result[i]!;
      result[i] = cut > 3 && cut < text.length ? '… ' + text.slice(cut) : fitPanelId(text, room);
    }
  }
  return result;
}

export function ChecklistRow({
  label,
  status,
  selected,
  width,
  expand,
  number,
}: {
  label: string;
  status: 'pending' | 'in_progress' | 'completed';
  selected: boolean;
  width: number;
  expand: boolean;
  number?: string;
}) {
  const done = status === 'completed';
  const active = status === 'in_progress';
  const mark = panelIcons
    ? done
      ? '✓'
      : active
        ? '▶'
        : '○'
    : done
      ? '[x]'
      : active
        ? '[~]'
        : '[ ]';
  const prefix = (selected ? '› ' : '  ') + (number ? number + '. ' : '');
  const indent = displayWidth(prefix + mark + ' ');
  const room = Math.max(1, width - indent);
  const text = label;
  const wrap = selected && expand;
  const first = truncateDisplay(text, room, wrap ? '' : '…');
  const boundary = wrap && first !== text ? first.lastIndexOf(' ') : -1;
  const head = boundary > first.length / 2 ? first.slice(0, boundary) : first;
  const tail = wrap ? text.slice(head.length).trimStart() : '';
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end" {...panelFocus(selected)}>
        <Text color={selected ? theme.accent : theme.textMuted}>{prefix}</Text>
        <Text color={done ? theme.success : active ? theme.warn : theme.textMuted}>{mark} </Text>
        <Text
          bold={selected}
          color={selected ? theme.textPrimary : done ? theme.textMuted : theme.textSecondary}
        >
          {head}
        </Text>
      </Text>
      {tail ? (
        <Text color={theme.textSecondary} wrap="truncate-end">
          {' '.repeat(indent) + truncateDisplay(tail, room)}
        </Text>
      ) : null}
    </Box>
  );
}
