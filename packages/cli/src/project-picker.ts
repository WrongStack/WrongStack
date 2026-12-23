/**
 * Interactive project picker for the CLI.
 *
 * Renders an arrow-navigable, scrollable menu listing known projects,
 * plus actions like "Start new session" and "Previous sessions".
 * Uses raw terminal input to capture arrow keys and Enter.
 *
 * @module project-picker
 */
import { StringDecoder } from 'node:string_decoder';
import { color, sanitizeTerminalText } from '@wrongstack/core/utils';
import { dropLastGrapheme, pickerKeyDecoder } from './picker-key-state.js';
import { clip } from './picker-ui.js';
import type { ProjectEntry } from './services/project-manifest.js';
import { loadManifest } from './services/project-manifest.js';

// ── ANSI constants ────────────────────────────────────────────────────────

const CSI = '\x1b[';
const CURSOR_HIDE = `${CSI}?25l`;
const CURSOR_SHOW = `${CSI}?25h`;
const CLEAR_SCREEN = `${CSI}2J`;
const CURSOR_HOME = `${CSI}H`;

const ARROW_UP = '\x1b[A';
const ARROW_DOWN = '\x1b[B';
const ARROW_UP_ALT = '\x1bOA';
const ARROW_DOWN_ALT = '\x1bOB';
const PAGE_UP = '\x1b[5~';
const PAGE_DOWN = '\x1b[6~';
const ENTER = '\r';
const CTRL_C = '\x03';
const ESC = '\x1b';
const BS = '\x7f';

// ── Types ─────────────────────────────────────────────────────────────────

export interface PickerItem {
  key: string; // unique identifier
  label: string; // primary display line
  subtitle?: string | undefined; // secondary dim line (e.g. path)
  meta?: string | undefined; // right-aligned info (e.g. "yesterday")
  kind: 'project' | 'action';
}

export interface PickerConfig {
  title: string;
  items: PickerItem[];
  globalConfigPath?: string | undefined;
}

export interface PickerResult {
  kind: 'project' | 'action';
  key: string;
  /** Resolved project entry (only set when kind === 'project') */
  project?: ProjectEntry | undefined;
  /** Action identifier: 'new-session', 'prev-sessions', 'quit' */
  action?: 'new-session' | 'prev-sessions' | 'quit' | undefined;
}

// ── Helpers ───────────────────────────────────────────────────────────────

function fmtLastSeen(iso: string | undefined): string {
  if (!iso) return 'never';
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

/**
 * Get the terminal height, defaulting to 24 if it can't be determined.
 */
function terminalHeight(): number {
  return process.stdout.rows || 24;
}

/**
 * Build the picker items from the projects manifest plus built-in actions.
 */
export async function buildPickerItems(opts: {
  globalConfigPath?: string | undefined;
  currentProjectRoot?: string | undefined;
}): Promise<PickerItem[]> {
  const manifest = await loadManifest(opts.globalConfigPath);
  const sorted = [...manifest.projects].sort((a, b) => {
    if (a.lastSeen && b.lastSeen) {
      const cmp = b.lastSeen.localeCompare(a.lastSeen);
      return cmp !== 0 ? cmp : a.name.localeCompare(b.name);
    }
    if (a.lastSeen) return -1;
    if (b.lastSeen) return 1;
    return a.name.localeCompare(b.name);
  });

  const items: PickerItem[] = [];

  for (const p of sorted) {
    const isCurrent = p.root === opts.currentProjectRoot;
    const marker = isCurrent ? '●' : ' ';
    items.push({
      key: p.slug,
      label: `${marker} ${p.name}`,
      subtitle: p.root,
      meta: fmtLastSeen(p.lastSeen),
      kind: 'project',
    });
  }

  // Divider + action items
  items.push(
    { key: '__divider__', label: '─'.repeat(32), kind: 'action' },
    { key: 'new-session', label: '+  Start new session', kind: 'action', meta: 'current project' },
    { key: 'prev-sessions', label: '⏱  Previous sessions', kind: 'action', meta: 'resume' },
    { key: 'quit', label: 'q  Quit', kind: 'action' },
  );

  return items;
}

// ── Rendering ─────────────────────────────────────────────────────────────

function renderPickerFrame(
  items: PickerItem[],
  selectedIdx: number,
  scrollOffset: number,
  visibleHeight: number,
  title: string,
  filter: string,
  out: NodeJS.WriteStream,
): void {
  const width = out.columns || 80;
  const lines = [color.bold(color.amber('  ' + title))];
  const clean = (s: string) => sanitizeTerminalText(s).replace(/[\r\n]+/g, ' ');
  if (filter) {
    const prefix = width >= 18 ? '  Filter: ' : '❯ ';
    lines.push(color.cyan(prefix) + clip(clean(filter), width - prefix.length - 1, true) + '█');
  }
  lines.push(color.dim('─'.repeat(Math.min(width, 60))));
  const end = Math.min(items.length, scrollOffset + visibleHeight);
  for (let i = scrollOffset; i < end; i++) {
    const item = items[i];
    if (!item) continue;
    if (item.key === '__divider__') {
      const message = filter ? 'No matches · Esc clear' : 'No projects registered';
      lines.push(color.dim(i === 0 ? message : item.label));
      continue;
    }
    const selected = i === selectedIdx;
    const prefix = selected ? color.bold(color.cyan(' ▸ ')) : '   ';
    const label = clean(item.label);
    const meta = item.meta ? color.dim('  ' + item.meta) : '';
    lines.push(prefix + (selected ? color.bold(label) : label) + meta);
    // Reserve exactly one extra line for the focused path, not one per item.
    if (selected && item.subtitle) {
      lines.push(color.dim('     ' + clip(clean(item.subtitle), width - 5, true)));
    }
  }
  if (items.length > visibleHeight)
    lines.push(color.dim('  ↑ ' + (scrollOffset + 1) + '-' + end + ' of ' + items.length + ' ↓'));
  const hints = filter
    ? 'Esc clear   ↑↓ navigate   Enter select   Ctrl+C quit'
    : 'Type to filter   ↑↓ navigate   PgUp PgDn page   Enter select   q quit';
  lines.push(
    color.dim(width < 56 ? (filter ? '↑↓ Enter Esc clear ^C' : '↑↓ move · Enter · q quit') : hints),
  );
  out.write(CLEAR_SCREEN + CURSOR_HOME + lines.map((line) => clip(line, width)).join('\n'));
}

/**
 * Filter items by a case-insensitive substring match against label and subtitle.
 * Only project items are filtered; action items and dividers always appear.
 *
 * @public — exported for testing
 */
export function filterItems(allItems: PickerItem[], filter: string): PickerItem[] {
  if (filter.length === 0) return allItems;

  const lower = filter.toLowerCase();
  const projectItems = allItems.filter((item) => {
    if (item.kind !== 'project') return true; // actions/dividers pass through
    const labelMatch = item.label.toLowerCase().includes(lower);
    const subMatch = item.subtitle?.toLowerCase().includes(lower);
    return labelMatch || subMatch;
  });

  // If filter yields no project results, still show action items + divider
  // So the user can ESC clear or quit
  return projectItems;
}

/**
 * Compute the effective visible height accounting for the filter bar overhead.
 *
 * @public — exported for testing
 */
export function effectiveVisibleHeight(baseVisibleHeight: number, filter: string): number {
  const overhead = filter.length > 0 ? 2 : 0; // filter bar + its divider
  return Math.max(3, baseVisibleHeight - overhead);
}

/**
 * Skip divider items at the given index, moving forward or backward.
 * Returns the adjusted index, clamped to bounds.
 *
 * @public — exported for testing
 */
export function skipDivider(items: PickerItem[], idx: number, direction: -1 | 1): number {
  let i = idx;
  while (i >= 0 && i < items.length && items[i]?.key === '__divider__') {
    i += direction;
  }
  return Math.max(0, Math.min(items.length - 1, i));
}

/**
 * Run the interactive project picker. Returns the selection or undefined on cancel.
 */
export async function runProjectPicker(opts: {
  globalConfigPath?: string | undefined;
  currentProjectRoot?: string | undefined;
}): Promise<PickerResult | undefined> {
  const stdin = process.stdin;
  const out = process.stdout;

  if (!stdin.isTTY || !out.isTTY) {
    // Non-TTY fallback: return undefined (caller should provide a usable message)
    return undefined;
  }

  const allItems = await buildPickerItems(opts);
  if (allItems.length === 0) return undefined;

  const title = 'Project Switch';
  // Title, divider, focused path, scroll indicator and footer.
  const reservedRows = 5;

  return new Promise<PickerResult | undefined>((resolve) => {
    const wasRaw = stdin.isRaw;
    const wasPaused = stdin.isPaused();
    let filter = '';
    let displayItems = allItems;
    let selectedIdx = 0;
    let scrollOffset = 0;
    const decoder = new StringDecoder('utf8');

    const visibleHeight = () => {
      const base = terminalHeight() - reservedRows;
      return Math.max(1, Math.min(base - (filter ? 1 : 0), effectiveVisibleHeight(base, filter)));
    };

    const render = () => {
      const height = visibleHeight();
      scrollOffset = Math.max(
        0,
        Math.min(scrollOffset, displayItems.length - height),
        selectedIdx - height + 1,
      );
      renderPickerFrame(displayItems, selectedIdx, scrollOffset, height, title, filter, out);
    };

    const applyFilter = (newFilter: string) => {
      filter = newFilter;
      displayItems = filterItems(allItems, filter);
      // Reset position to top
      selectedIdx = 0;
      scrollOffset = 0;
      // With no matching project, the divider becomes a non-actionable
      // empty-state row. Down still reaches the first action explicitly.
      if (!filter) selectedIdx = skipDivider(displayItems, 0, 1);
    };

    const navigateDown = () => {
      if (selectedIdx < displayItems.length - 1) {
        selectedIdx = skipDivider(displayItems, selectedIdx + 1, 1);
      }
      const vh = visibleHeight();
      if (selectedIdx >= scrollOffset + vh) {
        scrollOffset = selectedIdx - vh + 1;
      }
    };

    const navigateUp = () => {
      if (selectedIdx > 0) {
        selectedIdx = skipDivider(displayItems, selectedIdx - 1, -1);
      }
      if (selectedIdx < scrollOffset) {
        scrollOffset = selectedIdx;
      }
    };

    const pageUp = () => {
      const pageSize = Math.max(1, visibleHeight() - 1);
      const target = selectedIdx - pageSize;
      selectedIdx = Math.max(0, target);
      selectedIdx = skipDivider(displayItems, selectedIdx, -1);
      if (selectedIdx < scrollOffset) {
        scrollOffset = Math.max(0, selectedIdx - 1);
      }
    };

    const pageDown = () => {
      const pageSize = Math.max(1, visibleHeight() - 1);
      const target = selectedIdx + pageSize;
      selectedIdx = Math.min(displayItems.length - 1, target);
      selectedIdx = skipDivider(displayItems, selectedIdx, 1);
      const vh = visibleHeight();
      if (selectedIdx >= scrollOffset + vh) {
        scrollOffset = Math.min(displayItems.length - vh, selectedIdx - vh + 1);
        if (scrollOffset < 0) scrollOffset = 0;
      }
    };

    const onClose = () => {
      cleanup();
      resolve(undefined);
    };
    const cleanup = () => {
      input.dispose();
      stdin.off('data', onData);
      stdin.off('close', onClose);
      stdin.off('end', onClose);
      try {
        stdin.setRawMode(wasRaw);
      } catch {
        // A closed console may no longer support mode changes.
      }
      if (wasPaused) stdin.pause();
      out.write(CURSOR_SHOW);
    };

    /**
     * Check if a single character is printable (should be added to filter).
     * Excludes control characters (0x00-0x1F) and DEL (0x7F).
     */
    const isPrintable = (ch: string): boolean => {
      return !ch.startsWith(ESC) && ch >= ' ' && (ch < '\x7f' || ch >= '\xa0');
    };

    /** Handle one key press; returns true once the picker has resolved. */
    const handleKey = (ch: string): boolean => {
      // Ctrl+C — always quit
      if (ch === CTRL_C) {
        cleanup();
        out.write('\n');
        resolve(undefined);
        return true;
      }

      // Escape
      if (ch === ESC) {
        if (filter.length > 0) {
          // First ESC clears the filter
          applyFilter('');
          render();
          return false;
        }
        // No filter active — quit
        cleanup();
        out.write('\n');
        resolve(undefined);
        return true;
      }

      // Backspace — remove last char from filter
      if (ch === BS || ch === '\b') {
        if (filter.length > 0) {
          applyFilter(dropLastGrapheme(filter));
        }
        render();
        return false;
      }

      // Enter/Return
      if (ch === ENTER || ch === '\n') {
        const item = displayItems[selectedIdx];
        if (!item || item.key === '__divider__') return false;
        cleanup();
        out.write('\n');

        if (item.key === 'quit') {
          resolve(undefined);
        } else if (item.key === 'new-session') {
          resolve({ kind: 'action', key: 'new-session', action: 'new-session' });
        } else if (item.key === 'prev-sessions') {
          resolve({ kind: 'action', key: 'prev-sessions', action: 'prev-sessions' });
        } else {
          // Project item
          resolve({ kind: 'project', key: item.key });
        }
        return true;
      }

      // Special single-char navigation (only when filter is empty)
      if (filter.length === 0) {
        if (ch === 'q' || ch === 'Q') {
          cleanup();
          out.write('\n');
          resolve(undefined);
          return true;
        }
        if (ch === 'j') {
          navigateDown();
          render();
          return false;
        }
        if (ch === 'k') {
          navigateUp();
          render();
          return false;
        }
      }

      // Printable character → add to filter
      if (isPrintable(ch)) {
        applyFilter(filter + ch);
        render();
      }
      return false;
    };

    const input = pickerKeyDecoder((keys) => {
      for (const ch of keys) {
        if (typeof ch !== 'string') applyFilter(filter + ch.paste);
        else if (ch === PAGE_UP) pageUp();
        else if (ch === PAGE_DOWN) pageDown();
        else if (ch === ARROW_UP || ch === ARROW_UP_ALT) navigateUp();
        else if (ch === ARROW_DOWN || ch === ARROW_DOWN_ALT) navigateDown();
        else {
          if (handleKey(ch)) return;
          continue;
        }
        render();
      }
    });
    const onData = (chunk: Buffer | string) => {
      input.push(typeof chunk === 'string' ? chunk : decoder.write(chunk));
    };

    // Setup raw mode
    try {
      stdin.setRawMode(true);
    } catch {
      // Can't set raw mode — fallback
      resolve(undefined);
      return;
    }
    stdin.resume();
    out.write(CURSOR_HIDE);

    // Skip divider items to start on a valid entry
    selectedIdx = skipDivider(displayItems, 0, 1);

    // Initial render
    render();

    stdin.on('data', onData);

    stdin.once('close', onClose);
    stdin.once('end', onClose);
  });
}
