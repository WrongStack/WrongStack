/**
 * Inline chip token grammar, shared by the editable input for chip rendering
 * and whole-token cursor deletion. Attachment shapes stay in sync with the
 * AttachmentStore placeholder regex in @wrongstack/core:
 *   - seq-keyed  `[pasted|image|file #N …]`  (a cosmetic suffix after the seq,
 *     e.g. `, 123 lines`, is tolerated; legacy `[file #N]` is included)
 *   - path-keyed `[file:<path>]`
 * `[VIBE]` is a protocol chip: it renders and deletes as a token, but it is
 * not an attachment and must stay in the prompt sent to the refiner/agent.
 */

import { inputGraphemes } from './input-graphemes.js';
import { displayWidth } from './terminal-width.js';

/** Attachment placeholders only. Protocol tags must not be stripped as chips. */
export const ATTACHMENT_TOKEN_SRC = '\\[(?:pasted|image|file) #\\d+[^\\]]*\\]|\\[file:[^\\]]+\\]';
/** Protocol trigger rendered as a chip but kept in the prompt text. */
export const PROTOCOL_TOKEN_SRC = '\\[VIBE\\]';
export const INLINE_TOKEN_SRC = `${ATTACHMENT_TOKEN_SRC}|${PROTOCOL_TOKEN_SRC}`;

const AT_END = new RegExp(`(?:${INLINE_TOKEN_SRC})$`, 'i');
const AT_START = new RegExp(`^(?:${INLINE_TOKEN_SRC})`, 'i');
const GLOBAL = new RegExp(INLINE_TOKEN_SRC, 'gi');

/** True when appending `next` would make the current row exceed `width` columns. */
function rowWouldOverflow(rowChars: string, next: string, width: number): boolean {
  if (!rowChars) return false;
  return displayWidth(rowChars + next) > width;
}

/**
 * If a whole chip ends immediately before `cursor`, return the buffer and
 * cursor with that chip removed (so one backspace deletes the entire token,
 * anywhere in the line). Returns null when there's no chip there — the caller
 * falls back to a single-character delete.
 */
export function deleteTokenBackward(
  buffer: string,
  cursor: number,
): { buffer: string; cursor: number } | null {
  const pos = Number.isFinite(cursor)
    ? Math.max(0, Math.min(buffer.length, Math.floor(cursor)))
    : 0;
  const m = buffer.slice(0, pos).match(AT_END);
  if (!m) return null;
  const start = pos - m[0].length;
  return { buffer: buffer.slice(0, start) + buffer.slice(pos), cursor: start };
}

/**
 * Length of a chip that starts exactly at `cursor`, or 0 if none — lets a
 * forward delete drop the whole token in one keystroke.
 */
export function tokenLengthForward(buffer: string, cursor: number): number {
  const m = buffer.slice(cursor).match(AT_START);
  return m ? m[0].length : 0;
}

export function tokenSpanAt(buffer: string, cursor: number): { start: number; end: number } | null {
  const clamped = Math.max(0, Math.min(cursor, buffer.length));
  for (const m of buffer.matchAll(GLOBAL)) {
    const start = m.index ?? 0;
    const end = start + m[0].length;
    if (clamped >= start && clamped <= end) return { start, end };
  }
  return null;
}

interface ChipSpan {
  text: string;
  /** True for an attachment chip token, false for a plain run. */
  chip: boolean;
}

/** Split a string into chip / plain spans for styled rendering. */
export function splitChips(text: string): ChipSpan[] {
  if (!text) return [];
  const spans: ChipSpan[] = [];
  let last = 0;
  for (const m of text.matchAll(GLOBAL)) {
    const idx = m.index ?? 0;
    if (idx > last) spans.push({ text: text.slice(last, idx), chip: false });
    spans.push({ text: m[0], chip: true });
    last = idx + m[0].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last), chip: false });
  return spans;
}

/** One rendered cell of the input row. Exactly one of chip/prompt/cursor may be true. */
export interface InputCell {
  ch: string;
  /** Inside an attachment chip token. */
  chip: boolean;
  /** Part of the leading prompt (e.g. "› "). */
  prompt: boolean;
  /** The single cursor cell (rendered inverse). */
  cursor: boolean;
}

/**
 * Lay out `prompt + value` into wrapped rows of at most `width` columns, so the
 * input area can grow to exactly the number of visual lines its content needs.
 * Char-wrap (not word-wrap) keeps every cell index aligned with the buffer, so
 * the cursor lands on the right row/column. A cursor at end-of-buffer gets a
 * virtual trailing space cell (which may spill onto a fresh row, exactly like a
 * terminal). Newlines in `value` start a new row.
 */
export function layoutInputRows(
  prompt: string,
  value: string,
  cursor: number,
  width: number,
): InputCell[][] {
  const w = Math.max(1, Math.floor(width));
  // Mark which value-character offsets fall inside a chip token.
  const chipAt = new Array<boolean>(value.length).fill(false);
  let off = 0;
  for (const span of splitChips(value)) {
    if (span.chip) for (let i = 0; i < span.text.length; i++) chipAt[off + i] = true;
    off += span.text.length;
  }
  const cursorIdx = Math.max(0, Math.min(cursor, value.length));
  const cells: InputCell[] = [];
  for (const { segment } of inputGraphemes(prompt)) {
    cells.push({ ch: segment, chip: false, prompt: true, cursor: false });
  }
  for (const { segment, index } of inputGraphemes(value)) {
    cells.push({
      ch: segment,
      chip: chipAt[index] === true,
      prompt: false,
      cursor: cursorIdx >= index && cursorIdx < index + segment.length,
    });
  }
  if (cursorIdx >= value.length) {
    cells.push({ ch: ' ', chip: false, prompt: false, cursor: true });
  }
  // Wrap into rows: break on explicit '\n' (consumed) or when a row would
  // exceed `w` terminal columns (CJK/emoji are 2 cells, not 1).
  const rows: InputCell[][] = [];
  let row: InputCell[] = [];
  let rowChars = '';
  for (const cell of cells) {
    if (cell.ch === '\n' || cell.ch === '\r\n') {
      if (cell.cursor) {
        // A caret resting on a newline would be consumed with the row break
        // and vanish from the rendered input. Render it the way a terminal
        // does: a virtual trailing-space cell terminating the row (spilling
        // to a fresh row when this one is already full).
        if (rowWouldOverflow(rowChars, ' ', w)) {
          rows.push(row);
          row = [];
          rowChars = '';
        }
        row.push({ ch: ' ', chip: false, prompt: false, cursor: true });
        rowChars += ' ';
      }
      rows.push(row);
      row = [];
      rowChars = '';
      continue;
    }
    if (rowWouldOverflow(rowChars, cell.ch, w)) {
      rows.push(row);
      row = [];
      rowChars = '';
    }
    row.push(cell);
    rowChars += cell.ch;
  }
  if (row.length > 0 || rows.length === 0) rows.push(row);
  return rows;
}

/**
 * Inverse of {@link layoutInputRows}: given a pointer at visual
 * `(row, col)` (both 0-based; col is the column WITHIN the input area, i.e. the
 * prompt occupies the first columns of row 0), return the buffer cursor index
 * to place the caret. Mirrors layoutInputRows' wrapping exactly so the mapping
 * matches what's on screen. Clicking the prompt → start of buffer; clicking
 * past a row's last character → just after it; clicking below all rows → end of
 * buffer. Exported for the TUI input-click handler and unit tests.
 *
 * `cursor` is the caret index the layout was rendered with. It is needed
 * because layoutInputRows' geometry depends on it: a caret resting on a
 * consumed `\n` cell gets a virtual caret cell, which occupies a row of its
 * own when the row is already full. Without the same cursor this inverse
 * models one row fewer than the screen shows, and every row below the spill
 * resolves one line too far — Down skipped a line. Omit it only when no caret
 * cell applies (the default of -1 can never equal a cell's buffer index).
 */
export function inputIndexAtRowCol(
  prompt: string,
  value: string,
  width: number,
  row: number,
  col: number,
  cursor = -1,
): number {
  const w = Math.max(1, Math.floor(width));
  // Flat cells: prompt (buf = -1) then value (buf = its index). Newlines are
  // consumed as row breaks, exactly like layoutInputRows.
  const flat: Array<{ ch: string; buf: number }> = [];
  for (const { segment } of inputGraphemes(prompt)) flat.push({ ch: segment, buf: -1 });
  for (const { segment, index } of inputGraphemes(value)) flat.push({ ch: segment, buf: index });

  const rows: Array<{ buf: number; ch: string }[]> = [];
  const starts: number[] = []; // value index where each row's content begins
  let cur: Array<{ buf: number; ch: string }> = [];
  let curChars = '';
  let curStart = 0;
  for (const cell of flat) {
    if (cell.ch === '\n' || cell.ch === '\r\n') {
      rows.push(cur);
      starts.push(curStart);
      // Mirror layoutInputRows' spilled caret cell. When this consumed '\n' is
      // the caret cell and the row is already full, the layout cannot fit the
      // virtual caret space on it and terminates that row, giving the caret a
      // row of its own. Modelling one row fewer here shifted every row below
      // the spill by a line, so Down from the caret row skipped a whole line.
      if (
        cell.buf >= 0 &&
        cursor >= cell.buf &&
        cursor < cell.buf + cell.ch.length &&
        rowWouldOverflow(curChars, ' ', w)
      ) {
        // Only the virtual caret cell is on this row, and it carries no
        // buffer character — it stands for the '\n' itself. A zero-width cell
        // makes every column on this caret-only row resolve to that index:
        // column 0 hits it, later columns fall through to the row's last
        // value cell. Using a real space would make column > 0 resolve one
        // past the '\n', so Up from a shorter line could not reach the caret.
        rows.push([{ buf: cell.buf, ch: '' }]);
        starts.push(cell.buf);
      }
      cur = [];
      curChars = '';
      curStart = cell.buf + cell.ch.length; // content after the newline
      continue;
    }
    if (rowWouldOverflow(curChars, cell.ch, w)) {
      rows.push(cur);
      starts.push(curStart);
      cur = [];
      curChars = '';
      curStart = -1;
    }
    if (cur.length === 0 && cell.buf >= 0) curStart = cell.buf;
    cur.push({ buf: cell.buf, ch: cell.ch });
    curChars += cell.ch;
  }
  if (cur.length > 0 || rows.length === 0) {
    rows.push(cur);
    starts.push(curStart);
  }

  const clamp = (n: number) => Math.max(0, Math.min(value.length, n));
  if (!Number.isFinite(row) || row < 0) return 0;
  const rowIdx = Math.floor(row);
  if (rowIdx >= rows.length) return value.length;
  const r = rows[rowIdx] as { buf: number; ch: string }[];
  const c = Math.max(0, col);
  let visual = 0;
  for (const cell of r) {
    const span = displayWidth(cell.ch);
    const hit = span <= 0 ? visual === c : c >= visual && c < visual + span;
    if (hit) {
      return cell.buf < 0 ? 0 : clamp(cell.buf); // prompt cell → start of value
    }
    visual += span;
  }
  // Past the last visible cell: place after the row's last value char…
  for (let k = r.length - 1; k >= 0; k--) {
    const b = (r[k] as { buf: number; ch: string }).buf;
    if (b >= 0) return clamp(b + r[k]!.ch.length);
  }
  // …or, for an empty / prompt-only row, at the row's start offset.
  const start = starts[row];
  return clamp(start !== undefined && start >= 0 ? start : value.length);
}
