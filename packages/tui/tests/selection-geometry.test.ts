/** Pure selection-geometry contracts, extracted from drag-selection-copy.test.tsx
 *  (800-line limit) — no mocks, no mounting: scrollable-history's exported helpers. */
import { describe, expect, it } from 'vitest';
import {
  assembleSelectionText,
  buildMountedCardSpans,
  isOutOfBand,
  type MountedCardSpan,
  normalizeSelection,
  type SelectionRect,
  selectionHitAt,
  selectionTouchedEntryIds,
} from '../src/components/scrollable-history.js';
import type { RenderGroup } from '../src/components/history/tool-group.js';
import type { HistoryEntry } from '../src/components/history.js';
import { EntryHeightCache } from '../src/height-cache.js';

describe('isOutOfBand', () => {
  it('flags columns outside the rendered card band', () => {
    // The rendered band width is `viewportWidth - SCROLLBAR_HIT_WIDTH`,
    // captured in `termWidth` inside ScrollableHistory. Everything inside the
    // band is selectable; only the band-relative extremes are rejected.
    expect(isOutOfBand(-1, 80)).toBe(true);
    expect(isOutOfBand(0, 80)).toBe(false);
    expect(isOutOfBand(79, 80)).toBe(false);
    expect(isOutOfBand(80, 80)).toBe(true);
  });
});

describe('normalizeSelection', () => {
  it('orders endpoints regardless of drag direction', () => {
    const a = { row: 5, col: 12 };
    const b = { row: 3, col: 18 };
    const rect = normalizeSelection(a, b, true);
    expect(rect).toEqual({
      topLeft: { row: 3, col: 12 },
      bottomRight: { row: 5, col: 18 },
      inProgress: true,
    });
  });
});

describe('buildMountedCardSpans + selectionHitAt', () => {
  // Build a tiny, deterministic render-group list spanning two cards. Heights
  // are pinned through the height cache so the visibleClip math is stable.
  function fakeGroup(id: number): RenderGroup {
    return { type: 'single', entry: { id, kind: 'assistant', text: 'x' } };
  }
  const cache = new EntryHeightCache();
  cache.sync([10, 11]);
  cache.record(10, 3);
  cache.record(11, 2);
  const spans: MountedCardSpan[] = buildMountedCardSpans({
    renderGroups: [fakeGroup(10), fakeGroup(11)],
    heightCache: cache,
    scrolled: false,
    clip: 0,
    tailRows: 0,
    viewportRows: 10,
  });

  it('returns per-card viewport spans covering the mounted rows', () => {
    // Pinned frames with mounted stack shorter than the viewport park the
    // first card at row `vp - mountedRows`. With total mountedRows=5 and
    // viewportRows=10, the slack is 5, so card 10 occupies rows 5..8 and
    // card 11 occupies rows 8..10 — mirroring the flex-end Ink layout.
    expect(spans).toEqual([
      { entryId: 10, viewportStartRow: 5, viewportEndRow: 8, totalRows: 3 },
      { entryId: 11, viewportStartRow: 8, viewportEndRow: 10, totalRows: 2 },
    ]);
  });

  it('finds the card whose viewport row range contains the cell', () => {
    expect(selectionHitAt(5, spans)).toEqual({ entryId: 10 });
    expect(selectionHitAt(7, spans)).toEqual({ entryId: 10 });
    expect(selectionHitAt(8, spans)).toEqual({ entryId: 11 });
    expect(selectionHitAt(9, spans)).toEqual({ entryId: 11 });
  });

  it('returns null for gaps and out-of-viewport rows', () => {
    expect(selectionHitAt(-1, spans)).toBeNull();
    expect(selectionHitAt(99, spans)).toBeNull();
  });
});

describe('selectionTouchedEntryIds', () => {
  const cards = [
    { entryId: 10, viewportStartRow: 0, viewportEndRow: 3 },
    { entryId: 11, viewportStartRow: 4, viewportEndRow: 6 },
  ];

  it('returns the card when the rect touches even ONE of its rows', () => {
    const rect: SelectionRect = {
      topLeft: { row: 1, col: 4 },
      bottomRight: { row: 1, col: 12 },
      inProgress: false,
    };
    // Block-based: a single-row touch claims the whole block — the id is all
    // that survives; no row/col clipping exists anymore.
    expect(selectionTouchedEntryIds({ selection: rect, cards })).toEqual([10]);
  });

  it('returns every touched card in viewport order across a multi-card drag', () => {
    const rect: SelectionRect = {
      topLeft: { row: 2, col: 10 },
      bottomRight: { row: 5, col: 30 },
      inProgress: false,
    };
    // Rows 2..5 touch card 10 (rows 0..2) and card 11 (rows 4..5); the ids
    // come back in document order regardless of drag direction.
    expect(selectionTouchedEntryIds({ selection: rect, cards })).toEqual([10, 11]);
  });

  it('returns no ids when the selection lands in a gap', () => {
    const rect: SelectionRect = {
      topLeft: { row: 3, col: 0 },
      bottomRight: { row: 3, col: 79 },
      inProgress: false,
    };
    expect(selectionTouchedEntryIds({ selection: rect, cards })).toEqual([]);
  });
});

describe('assembleSelectionText', () => {
  const CARD_TEXT = 'line one\nline two\nline three';
  const entries = new Map<number, HistoryEntry>([
    [42, { id: 42, kind: 'assistant', text: CARD_TEXT }],
  ]);

  it('returns "" when no blocks are touched', () => {
    expect(assembleSelectionText({ entryIds: [], entriesById: entries })).toBe('');
  });

  it('copies the WHOLE block from a partial touch — no row/col slicing', () => {
    // The core block contract: one touched block = its full copyable text,
    // regardless of which rows/cols the drag actually passed over.
    expect(assembleSelectionText({ entryIds: [42], entriesById: entries })).toBe(CARD_TEXT);
  });

  it('joins distinct blocks in the given order with the "---" card boundary', () => {
    const entries2 = new Map<number, HistoryEntry>([
      [42, { id: 42, kind: 'assistant', text: 'A' }],
      [43, { id: 43, kind: 'assistant', text: 'B' }],
    ]);
    expect(assembleSelectionText({ entryIds: [42, 43], entriesById: entries2 })).toBe('A\n---\nB');
  });

  it('returns "" when the underlying entry is no longer in the map', () => {
    expect(assembleSelectionText({ entryIds: [999], entriesById: entries })).toBe('');
  });

  it('skips unknown ids but keeps the known blocks around them', () => {
    const entries2 = new Map<number, HistoryEntry>([
      [42, { id: 42, kind: 'assistant', text: 'A' }],
      [44, { id: 44, kind: 'assistant', text: 'C' }],
    ]);
    expect(assembleSelectionText({ entryIds: [42, 999, 44], entriesById: entries2 })).toBe(
      'A\n---\nC',
    );
  });

  it('expands every member of a compact tool group as ONE block', () => {
    const groupEntries = new Map<number, HistoryEntry>([
      [50, { id: 50, kind: 'assistant', text: 'first' }],
      [51, { id: 51, kind: 'assistant', text: 'second' }],
    ]);
    const toolGroupsByHeadId = new Map<number, readonly number[]>([[50, [50, 51]]]);
    const expected = JSON.stringify([groupEntries.get(50), groupEntries.get(51)], null, 2);
    expect(
      assembleSelectionText({ entryIds: [50], entriesById: groupEntries, toolGroupsByHeadId }),
    ).toContain(expected);
  });
});
