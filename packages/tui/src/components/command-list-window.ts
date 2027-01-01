import { displayWidth, sanitizeTerminalText } from '../terminal-width.js';

/** Stop at a complete argument group instead of displaying half a flag. */
export function commandArgsPreview(value: string, width: number): string {
  const hint = sanitizeTerminalText(value).replace(/\s+/gu, ' ').trim();
  if (!Number.isFinite(width) || width <= 0) return '';
  if (displayWidth(hint) <= width) return hint;
  let prefix = '';
  for (const match of hint.matchAll(/\[[^\]]*\]|<[^>]*>|\S+/gu)) {
    const next = prefix ? prefix + ' ' + match[0] : match[0];
    if (displayWidth(next) + 2 > width) break;
    prefix = next;
  }
  return prefix ? prefix + ' …' : '…';
}

export type CommandRow<T> =
  | { type: 'header'; category: string }
  | { type: 'item'; item: T; index: number };

/** Category context shares the row budget; it must never displace the focus. */
export function commandListWindow<T extends { category: string }>(
  items: readonly T[],
  selected: number,
  capacity: number,
): { rows: CommandRow<T>[]; above: number; below: number; focus: number } {
  const safeSelected = Number.isFinite(selected) ? Math.floor(selected) : 0;
  const safeCapacity = Number.isFinite(capacity) ? Math.floor(capacity) : 1;
  const focus = Math.max(0, Math.min(safeSelected, items.length - 1));
  const limit = Math.max(1, safeCapacity);
  if (items.length === 0) return { rows: [], above: 0, below: 0, focus };
  const rows: CommandRow<T>[] = [];
  let category = '';
  for (const [index, item] of items.entries()) {
    const next = item.category || 'App';
    if (next !== category && limit > 1) {
      category = next;
      rows.push({ type: 'header', category });
    }
    rows.push({ type: 'item', item, index });
  }
  const focusedRow = rows.findIndex((row) => row.type === 'item' && row.index === focus);
  let start = Math.max(0, Math.min(rows.length - limit, focusedRow - Math.floor(limit / 2)));
  let visible = rows.slice(start, start + limit);
  if (visible[0]?.type === 'item' && limit > 1) {
    // Reserve one slot for the category, shifting only if focus would be lost.
    if (focusedRow >= start + limit - 1) start++;
    visible = rows.slice(start, start + limit - 1);
    const first = visible[0];
    if (first?.type === 'item') {
      visible.unshift({ type: 'header', category: first.item.category || 'App' });
    }
  }
  // A trailing section label belongs to the next page, not this one.
  if (visible.at(-1)?.type === 'header') visible.pop();
  const indices = visible.flatMap((row) => (row.type === 'item' ? [row.index] : []));
  return {
    rows: visible,
    above: indices[0] ?? 0,
    below: items.length - (indices.at(-1) ?? focus) - 1,
    focus,
  };
}
