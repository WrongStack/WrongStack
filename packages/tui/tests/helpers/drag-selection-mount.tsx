/** Shared mount harness for the drag-selection / copy interaction tests.
 *  Extracted from drag-selection-copy.test.tsx to keep that file under the
 *  800-line limit; the clipboard + ink `measureElement` mocks stay in the
 *  importing test files (vi.mock is per-file). */
import { render } from 'ink-testing-library';
import { COPY_ICON_RAIL_COL } from '../../src/components/history/copy-icon.js';
import type { HistoryEntry } from '../../src/components/history.js';
import {
  type HistoryScrollController,
  ScrollableHistory,
} from '../../src/components/scrollable-history.js';
import { SCROLLBAR_HIT_WIDTH } from '../../src/hit-test.js';

export interface MountedHandle {
  controller: HistoryScrollController;
  copyIconCol: number;
  entries: readonly HistoryEntry[];
  lastFrame: () => string;
  unmount: () => void;
}

/** Mount a minimal ScrollableHistory and wait one frame so the controller
 *  ref is populated. We use `viewportRows={1}` with single-line entries so
 *  every card mounts deterministically at row 0 — ink-testing-library's
 *  `measureElement` returns 0 (no real yoga), which collapses `pinnedSlack`
 *  to `vp` under larger viewports and pushes all cards off-screen. With
 *  `viewportRows={1}` the slack is always 0 and the first card's icon row
 *  is always row 0. */
export function mountHistory(entries: readonly HistoryEntry[], maxWidth = 120): MountedHandle {
  const controllerRef: { current: HistoryScrollController | null } = { current: null };
  const app = render(
    <ScrollableHistory
      entries={[...entries]}
      viewportRows={1}
      controllerRef={controllerRef}
      maxWidth={maxWidth}
      autonomyMode="off"
      multiDiffSummaryThreshold={5}
    />,
  );
  // Force a frame so useEffect runs and controllerRef is populated.
  app.rerender(
    <ScrollableHistory
      entries={[...entries]}
      viewportRows={1}
      controllerRef={controllerRef}
      maxWidth={maxWidth}
      autonomyMode="off"
      multiDiffSummaryThreshold={5}
    />,
  );
  if (controllerRef.current === null) throw new Error('controllerRef not populated');
  return {
    controller: controllerRef.current,
    copyIconCol: Math.min(app.stdout.columns, maxWidth) - SCROLLBAR_HIT_WIDTH + COPY_ICON_RAIL_COL,
    entries,
    lastFrame: () => app.frames[app.frames.length - 1] ?? '',
    unmount: () => app.unmount(),
  };
}

export function textEntry(id: number, text: string): HistoryEntry {
  return { id, kind: 'assistant', text };
}

export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
