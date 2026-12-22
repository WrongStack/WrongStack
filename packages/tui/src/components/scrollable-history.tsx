import type React from 'react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { type CellRange, mountedTextRuns, type TextRun } from '../cell-selection.js';
import { EntryHeightCache } from '../height-cache.js';
import { SCROLLBAR_HIT_WIDTH } from '../hit-test.js';
import { useActiveTheme } from '../hooks/use-active-theme.js';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { Box, type DOMElement, measureElement } from '../ink.js';
import { computeLayout } from '../layout-engine.js';
import {
  anchorTopRow,
  contentRows,
  maxTopRow,
  planFromAnchor,
  planPinned,
  type ScrollAnchor,
  type ScrollGeometry,
} from '../scroll-anchor.js';
import { setTuiHistoryMemoryGauges } from '../tui-memory-counters.js';
import { EntryErrorBoundary } from './entry-error-boundary.js';
import { findArmedNextStepsEntryId } from './history/entry.js';
import { railMargin } from './history/entry-helpers.js';
import {
  createSelectionBandStore,
  type SelectionBandStore,
} from './history/selection-band-store.js';
import {
  TOOL_STREAM_MARGIN_Y,
  ToolPendingLine,
  toolPendingLineHeight,
} from './history/stream-box.js';
import {
  estimateRenderGroupRows,
  groupEntries,
  renderGroupId,
  ToolGroup,
} from './history/tool-group.js';
import { useHistoryController } from './history/use-history-controller.js';
import {
  AssistantStreamBox,
  assistantStreamBoxHeight,
  Entry,
  type HistoryEntry,
  MAX_STREAM_DISPLAY_CHARS,
  ToolStreamBox,
  tailForDisplay,
  toolStreamBoxHeight,
} from './history.js';
import { TextSelectionOverlay } from './text-selection-overlay.js';

// ── Re-exports from extracted modules ────────────────────────────────────
export type { HistoryScrollController } from './history/scroll-controller-types.js';
export {
  buildMountedCardSpans,
  type MountedCardSpan,
  scrollbarThumb,
  scrollOffsetForTrackRow,
  selectionHitAt,
} from './history/scrollbar-geometry.js';
export {
  assembleSelectionText,
  isOutOfBand,
  normalizeSelection,
  type SelectionRect,
  selectionTouchedEntryIds,
} from './history/selection-helpers.js';

// ── Internal imports from extracted modules ──────────────────────────────
import type { ScrollableHistoryProps } from './history/scroll-controller-types.js';
import { buildMountedCardSpans, type MountedCardSpan } from './history/scrollbar-geometry.js';
import { Scrollbar } from './history/scrollbar-rail.js';

/** Minimum extra rows mounted per underfill-correction step. */
const UNDERFILL_BUMP_ROWS = 16;
/** Cap on underfill-correction steps per anchor position (loop guard). */
const MAX_UNDERFILL_BUMPS = 8;

/**
 * Bounded history viewport with stable-anchor virtual scrolling.
 */
export const ScrollableHistory = memo(function ScrollableHistory({
  entries,
  toolStream,
  streamingText,
  viewportRows,
  bannerAnimationStartedAt,
  onBannerReplay,
  controllerRef,
  onScrollInfo,
  maxWidth,
  setSuggestions,
  autonomyMode,
  nextStepsAutoSubmitLabel,
  nextStepsAutoSubmitDeadlineMs,
  multiDiffSummaryThreshold,
  todos,
  showModelReasoning,
  showSageMemoryInject,
  layoutStore,
  markedEntryId = null,
  onRequestOlderEntries,
  selectionMode = 'block',
  toolResultViewMode = 'normal',
  toolResultViewOverrides,
  onToolResultViewChange,
}: ScrollableHistoryProps): React.ReactElement {
  useActiveTheme();
  const { columns: viewportWidth } = useTerminalSize({ maxWidth });
  const termWidth = useMemo(
    () => Math.max(1, viewportWidth - SCROLLBAR_HIT_WIDTH),
    [viewportWidth],
  );
  const armedNextStepsEntryId = useMemo(
    () => findArmedNextStepsEntryId(entries, nextStepsAutoSubmitLabel),
    [entries, nextStepsAutoSubmitLabel],
  );

  const toolTail = toolStream?.text
    ? tailForDisplay(toolStream.text, MAX_STREAM_DISPLAY_CHARS)
    : '';
  const toolTailHeight = toolStream
    ? toolTail
      ? toolStreamBoxHeight(toolStream.name)
      : toolPendingLineHeight()
    : 0;
  const assistantTail = streamingText
    ? tailForDisplay(streamingText, MAX_STREAM_DISPLAY_CHARS)
    : '';
  const assistantTailHeight = assistantTail ? assistantStreamBoxHeight() : 0;
  const viewModeForEntry = useCallback(
    (entryId: number) => toolResultViewOverrides?.get(entryId) ?? toolResultViewMode,
    [toolResultViewMode, toolResultViewOverrides],
  );
  const groupedEntries = useMemo(
    () => groupEntries(entries, viewModeForEntry),
    [entries, viewModeForEntry],
  );
  const groupIds = useMemo(() => groupedEntries.map(renderGroupId), [groupedEntries]);
  const groupIdsKey = groupIds.join(',');

  const heightCacheRef = useRef<EntryHeightCache | null>(null);
  if (heightCacheRef.current === null) heightCacheRef.current = new EntryHeightCache();
  const heightCache = heightCacheRef.current;
  // Instance-scoped highlight-band store: survives re-renders, dies with this
  // component (a history-gen remount gets a fresh store). The controller
  // publishes selection geometry here; the Scrollbar subscribes. No card
  // ever re-renders on drag motion because none subscribe.
  const selectionBandStoreRef = useRef<SelectionBandStore | null>(null);
  if (selectionBandStoreRef.current === null) {
    selectionBandStoreRef.current = createSelectionBandStore();
  }
  const selectionBandStore = selectionBandStoreRef.current;
  const entryNodeRefs = useRef(new Map<number, DOMElement>());
  const measuredGroupIdsRef = useRef(new Set<number>());
  const liveToolHeaderRowRef = useRef<number | null>(null);
  const mountedGroupSpansRef = useRef<readonly MountedCardSpan[]>([]);
  const bannerSpansRef = useRef<readonly MountedCardSpan[]>([]);
  const spansSignatureRef = useRef('');
  const selectionRef = useRef<{
    anchor: { row: number; col: number } | null;
    head: { row: number; col: number } | null;
    inProgress: boolean;
  }>({ anchor: null, head: null, inProgress: false });
  const entriesByIdRef = useRef(new Map<number, HistoryEntry>());
  entriesByIdRef.current = new Map(entries.map((entry) => [entry.id, entry]));
  const preparedGroupIdsRef = useRef<string | null>(null);
  const preparedEstimateWidthRef = useRef<number | null>(null);

  const reasoningKey = showModelReasoning === false ? '|r0' : '';
  const sageKey = showSageMemoryInject === false ? '|s0' : '';
  const toolViewKey = entries
    .filter((entry) => entry.kind === 'tool')
    .map((entry) => `${entry.id}:${viewModeForEntry(entry.id)}`)
    .join(',');
  const cacheKey =
    (layoutStore ? `${groupIdsKey}|w${termWidth}` : groupIdsKey) +
    reasoningKey +
    sageKey +
    `|tv${toolViewKey}`;
  if (preparedGroupIdsRef.current !== cacheKey || preparedEstimateWidthRef.current !== termWidth) {
    const widthChanged =
      preparedEstimateWidthRef.current !== null && preparedEstimateWidthRef.current !== termWidth;
    const presentationChanged =
      preparedGroupIdsRef.current !== null && preparedGroupIdsRef.current !== cacheKey;
    if (widthChanged || presentationChanged) {
      measuredGroupIdsRef.current.clear();
    }
    heightCache.sync(groupIds);
    const retainedIds = new Set(groupIds);
    for (const id of measuredGroupIdsRef.current) {
      if (!retainedIds.has(id)) measuredGroupIdsRef.current.delete(id);
    }

    if (layoutStore) {
      layoutStore.setTermWidth(termWidth);
      layoutStore.retain(new Set(groupIds));
      for (const group of groupedEntries) {
        const id = renderGroupId(group);
        if (
          group.type !== 'tool-group' &&
          group.entry.kind === 'thinking' &&
          showModelReasoning === false
        ) {
          heightCache.record(id, 0);
          continue;
        }
        const stored = presentationChanged ? undefined : layoutStore.get(id);
        if (stored && stored.termWidth === termWidth) {
          if (stored.kind === 'measured' || !measuredGroupIdsRef.current.has(id)) {
            heightCache.record(id, stored.rows);
          }
          if (stored.kind === 'measured') measuredGroupIdsRef.current.add(id);
        } else {
          const firstToolId =
            group.type === 'tool-group'
              ? group.data.entries.find((entry) => entry.kind === 'tool')?.id
              : group.entry.kind === 'tool'
                ? group.entry.id
                : undefined;
          const estimatedRows = estimateRenderGroupRows(
            group,
            termWidth,
            showSageMemoryInject,
            firstToolId === undefined ? 'normal' : viewModeForEntry(firstToolId),
          );
          heightCache.record(id, estimatedRows);
          const kind = group.type === 'tool-group' ? 'tool-group' : group.entry.kind;
          const text =
            group.type === 'tool-group'
              ? group.data.name
              : ((group.entry as { text?: string }).text ?? '');
          layoutStore.set(
            id,
            computeLayout(id, kind, text, termWidth, {
              ...(group.type === 'tool-group' ? { groupCount: group.data.entries.length } : {}),
            }),
          );
        }
      }
    } else {
      const hiddenIds = new Set<number>();
      const estimateById = new Map(
        groupedEntries.map((group) => {
          const id = renderGroupId(group);
          const hidden =
            group.type !== 'tool-group' &&
            group.entry.kind === 'thinking' &&
            showModelReasoning === false;
          if (hidden) hiddenIds.add(id);
          return [
            id,
            hidden
              ? 0
              : estimateRenderGroupRows(
                  group,
                  termWidth,
                  showSageMemoryInject,
                  group.type === 'tool-group'
                    ? viewModeForEntry(group.data.entries[0]?.id ?? -1)
                    : group.entry.kind === 'tool'
                      ? viewModeForEntry(group.entry.id)
                      : 'normal',
                ),
          ] as const;
        }),
      );
      heightCache.recordMany(
        groupIds
          .filter((id) => hiddenIds.has(id) || !measuredGroupIdsRef.current.has(id))
          .map((id) => [id, estimateById.get(id) ?? 3] as const),
      );
    }

    preparedGroupIdsRef.current = cacheKey;
    preparedEstimateWidthRef.current = termWidth;
  }

  const vp = Math.max(1, viewportRows);

  const [anchor, setAnchor] = useState<{ id: number; clip: number } | null>(null);
  const [mountBump, setMountBump] = useState(0);

  const prevTermWidthRef = useRef(termWidth);
  if (prevTermWidthRef.current !== termWidth) {
    prevTermWidthRef.current = termWidth;
    setMountBump(0);
  }
  const prevVpRef = useRef(viewportRows);
  if (prevVpRef.current !== viewportRows) {
    prevVpRef.current = viewportRows;
    setMountBump(0);
  }
  const [, setMeasureTick] = useState(0);

  const geometry: ScrollGeometry = {
    cache: heightCache,
    groupCount: groupedEntries.length,
    viewportRows: vp,
    tailRows: toolTailHeight + assistantTailHeight,
  };

  const groupIndexByEntryIdRef = useRef<ReadonlyMap<number, number>>(new Map());
  groupIndexByEntryIdRef.current = useMemo(() => {
    const indexes = new Map<number, number>();
    groupedEntries.forEach((group, index) => {
      if (group.type === 'tool-group') {
        for (const entry of group.data.entries) indexes.set(entry.id, index);
      } else {
        indexes.set(group.entry.id, index);
      }
    });
    return indexes;
  }, [groupedEntries]);

  const groupIndexById = useMemo(() => {
    const indexes = new Map<number, number>();
    groupIds.forEach((id, index) => {
      indexes.set(id, index);
    });
    return indexes;
  }, [groupIds]);

  let effectiveAnchor: ScrollAnchor | null = null;
  if (anchor !== null && groupedEntries.length > 0 && maxTopRow(geometry) > 0) {
    const index = groupIndexById.get(anchor.id) ?? 0;
    const id = groupIds[index];
    const height = id === undefined ? 1 : (heightCache.getHeight(id) ?? 1);
    effectiveAnchor = {
      index,
      clip: Math.max(0, Math.min(Math.max(0, height - 1), anchor.clip)),
    };
  }
  const scrolled = effectiveAnchor !== null;

  const textViewportRef = useRef<DOMElement | null>(null);
  const [textSelection, setTextSelection] = useState<{
    range: CellRange | null;
    runs: readonly TextRun[];
  }>({ range: null, runs: [] });
  const { applyAnchor } = useHistoryController({
    selectionMode,
    readTextRuns: () => (textViewportRef.current ? mountedTextRuns(textViewportRef.current) : []),
    onTextSelection: (range, runs) => setTextSelection({ range, runs }),
    geometry,
    effectiveAnchor,
    groupIds,
    termWidth,
    vp,
    liveToolHeaderRowRef,
    viewModeForEntry,
    mountedGroupSpansRef,
    bannerSpansRef,
    onBannerReplay,
    selectionRef,
    entriesByIdRef,
    groupIndexByEntryIdRef,
    selectionBandStore,
    setAnchor,
    setMountBump,
    controllerRef,
    onToolResultViewChange,
  });

  const lastReportedScrolled = useRef<boolean | null>(null);
  const onScrollInfoRef = useRef(onScrollInfo);
  onScrollInfoRef.current = onScrollInfo;
  const planStartIdxRef = useRef(0);
  const requestOlderFiredRef = useRef(false);
  const onRequestOlderEntriesRef = useRef(onRequestOlderEntries);
  onRequestOlderEntriesRef.current = onRequestOlderEntries;
  useEffect(() => {
    if (lastReportedScrolled.current === scrolled) return;
    lastReportedScrolled.current = scrolled;
    onScrollInfoRef.current?.({ scrolled });
  }, [scrolled]);

  const bumpStep = Math.max(UNDERFILL_BUMP_ROWS, vp);
  const plan = effectiveAnchor
    ? planFromAnchor(geometry, effectiveAnchor, mountBump * bumpStep)
    : planPinned(geometry, mountBump * bumpStep);
  const renderGroups = groupedEntries.slice(plan.startIdx, plan.endIdx);
  const clip = effectiveAnchor?.clip ?? 0;
  planStartIdxRef.current = plan.startIdx;

  const totalRows = contentRows(geometry);
  setTuiHistoryMemoryGauges({
    historyRetainedEntries: entries.length,
    historyGroupedEntries: groupedEntries.length,
    historyMountedGroups: renderGroups.length,
    historyMountedEntries: renderGroups.reduce(
      (count, group) => count + (group.type === 'tool-group' ? group.data.entries.length : 1),
      0,
    ),
    historyCachedGroups: heightCache.size,
    historyMeasuredGroups: measuredGroupIdsRef.current.size,
    historyViewportRows: vp,
    historyTotalRows: totalRows,
  });
  const offsetFromBottom = scrolled
    ? Math.max(0, maxTopRow(geometry) - anchorTopRow(geometry, effectiveAnchor))
    : 0;

  const mountedTailRows = plan.mountTail ? toolTailHeight + assistantTailHeight : 0;
  // A pinned tail ends at the viewport bottom. In scrolled frames it
  // follows the mounted cards, offset by the top clip.
  const tailStart = scrolled
    ? heightCache.accumulatedHeight(plan.endIdx) -
      heightCache.accumulatedHeight(plan.startIdx) -
      clip
    : vp - mountedTailRows;
  const liveHeaderRow = tailStart + TOOL_STREAM_MARGIN_Y;
  liveToolHeaderRowRef.current =
    plan.mountTail && toolTail && toolStream && liveHeaderRow >= 0 && liveHeaderRow < vp
      ? liveHeaderRow
      : null;

  const allSpans = buildMountedCardSpans({
    renderGroups,
    heightCache,
    scrolled,
    clip,
    tailRows: mountedTailRows,
    viewportRows: vp,
    showModelReasoning,
    includeBanner: Boolean(onBannerReplay),
  });
  bannerSpansRef.current = allSpans.filter(
    (span) => entriesByIdRef.current.get(span.entryId)?.kind === 'banner',
  );
  const nextSpans = allSpans.filter(
    (span) => entriesByIdRef.current.get(span.entryId)?.kind !== 'banner',
  );

  const nextSignature = nextSpans
    .map((s) => `${s.entryId}:${s.viewportStartRow}:${s.viewportEndRow}`)
    .join('|');
  if (nextSignature !== spansSignatureRef.current) {
    if (selectionRef.current.anchor !== null && !selectionRef.current.inProgress) {
      selectionRef.current = { anchor: null, head: null, inProgress: false };
    }
    spansSignatureRef.current = nextSignature;
  }
  mountedGroupSpansRef.current = nextSpans;

  const markedSpan =
    markedEntryId == null
      ? undefined
      : allSpans.find(
          (span) => span.entryId === markedEntryId || span.entryIds?.includes(markedEntryId),
        );
  const markedKind = markedSpan ? entriesByIdRef.current.get(markedSpan.entryId)?.kind : undefined;
  const markedRow =
    markedSpan && markedKind ? markedSpan.viewportStartRow + railMargin(markedKind) : -1;

  useLayoutEffect(() => {
    let changed = false;
    for (const group of renderGroups) {
      const gid = renderGroupId(group);
      const node = entryNodeRefs.current.get(gid);
      if (!node) {
        if (!measuredGroupIdsRef.current.has(gid)) {
          measuredGroupIdsRef.current.add(gid);
          changed = true;
        }
        continue;
      }
      const margin = group.type !== 'tool-group' && group.entry.kind === 'turn-summary' ? 1 : 0;
      const actual = measureElement(node).height + margin;
      if (!measuredGroupIdsRef.current.has(gid)) {
        measuredGroupIdsRef.current.add(gid);
        changed = true;
      }
      if (actual < 0) continue;
      if (heightCache.getHeight(gid) !== actual) {
        heightCache.record(gid, actual);
        changed = true;
      }
      layoutStore?.markMeasured(gid, actual, termWidth);
    }

    const cur = effectiveAnchor;

    if (cur !== null) {
      if (maxTopRow(geometry) <= 0) {
        applyAnchor(null);
        return;
      }
      const anchorId = groupIds[cur.index];
      const anchorHeight = anchorId === undefined ? 1 : (heightCache.getHeight(anchorId) ?? 1);
      const normalizedClip = Math.max(0, Math.min(anchorHeight - 1, cur.clip));
      if (normalizedClip !== cur.clip) {
        applyAnchor({ index: cur.index, clip: normalizedClip });
        return;
      }
      const currentTop = heightCache.accumulatedHeight(cur.index) + normalizedClip;
      if (currentTop >= maxTopRow(geometry)) {
        applyAnchor(null);
        return;
      }

      const startTop = heightCache.accumulatedHeight(plan.startIdx);
      const mountedRows = heightCache.accumulatedHeight(plan.endIdx) - startTop;
      const visibleBudget = mountedRows - normalizedClip + (plan.mountTail ? geometry.tailRows : 0);
      if (
        visibleBudget < geometry.viewportRows &&
        plan.endIdx < geometry.groupCount &&
        mountBump < MAX_UNDERFILL_BUMPS
      ) {
        setMountBump((bump) => Math.min(MAX_UNDERFILL_BUMPS, bump + 1));
        return;
      }
    } else {
      const mountedRows = heightCache.totalHeight() - heightCache.accumulatedHeight(plan.startIdx);
      if (
        mountedRows + geometry.tailRows < geometry.viewportRows &&
        plan.startIdx > 0 &&
        mountBump < MAX_UNDERFILL_BUMPS
      ) {
        setMountBump((bump) => Math.min(MAX_UNDERFILL_BUMPS, bump + 1));
        return;
      }
    }

    if (
      scrolled &&
      planStartIdxRef.current === 0 &&
      onRequestOlderEntriesRef.current &&
      !requestOlderFiredRef.current
    ) {
      requestOlderFiredRef.current = true;
      onRequestOlderEntriesRef.current();
    }
    if (planStartIdxRef.current > 0) {
      requestOlderFiredRef.current = false;
    } else if (!scrolled) {
      requestOlderFiredRef.current = false;
    }

    if (changed) setMeasureTick((tick) => tick + 1);
  });

  return (
    // `vp` is measured after layout, so it is one frame late when the region
    // below grows (a panel opens). Shrink and clip here, on the side the reader
    // is not looking at; otherwise the overflow shows through the panel's blanks.
    <Box
      flexDirection="row"
      width={viewportWidth}
      height={vp}
      flexShrink={1}
      overflowY="hidden"
      alignItems={scrolled ? 'flex-start' : 'flex-end'}
    >
      <Box
        flexDirection="column"
        ref={textViewportRef}
        width={termWidth}
        flexShrink={0}
        height={vp}
        overflowX="hidden"
        overflowY="hidden"
        justifyContent={scrolled ? 'flex-start' : 'flex-end'}
      >
        <Box flexDirection="column" flexShrink={0} marginTop={scrolled && clip > 0 ? -clip : 0}>
          {renderGroups.map((group) => {
            const gid = renderGroupId(group);
            const setNode = (node: DOMElement | null): void => {
              if (node) entryNodeRefs.current.set(gid, node);
              else entryNodeRefs.current.delete(gid);
            };
            if (group.type === 'tool-group') {
              return (
                <Box key={`tool-group-${gid}`} ref={setNode} flexShrink={0}>
                  <EntryErrorBoundary label="tool group" resetKey={group.data.entries.length}>
                    <ToolGroup
                      data={group.data}
                      termWidth={termWidth}
                      viewMode={viewModeForEntry(group.data.entries[0]?.id ?? -1)}
                    />
                  </EntryErrorBoundary>
                </Box>
              );
            }
            const { entry } = group;
            const entryEl = (
              <EntryErrorBoundary
                label={entry.kind}
                resetKey={
                  entry.kind === 'tool'
                    ? (entry.output?.length ?? 0)
                    : 'text' in entry
                      ? entry.text.length
                      : 0
                }
              >
                <Entry
                  entry={entry}
                  termWidth={termWidth}
                  termHeight={vp}
                  bannerAnimationStartedAt={bannerAnimationStartedAt}
                  setSuggestions={setSuggestions}
                  autonomyMode={autonomyMode}
                  nextStepsAutoSubmitLabel={nextStepsAutoSubmitLabel}
                  nextStepsAutoSubmitDeadlineMs={
                    entry.id === armedNextStepsEntryId ? nextStepsAutoSubmitDeadlineMs : null
                  }
                  multiDiffSummaryThreshold={multiDiffSummaryThreshold}
                  todos={todos}
                  showModelReasoning={showModelReasoning}
                  showSageMemoryInject={showSageMemoryInject}
                  toolResultViewMode={
                    entry.kind === 'tool' ? viewModeForEntry(entry.id) : undefined
                  }
                />
              </EntryErrorBoundary>
            );
            return (
              <Box
                key={entry.id}
                ref={setNode}
                marginBottom={entry.kind === 'turn-summary' ? 1 : 0}
                flexShrink={0}
              >
                {entryEl}
              </Box>
            );
          })}

          {plan.mountTail && toolStream ? (
            toolTail ? (
              <ToolStreamBox
                name={toolStream.name}
                text={toolTail}
                inspectable
                startedAt={toolStream.startedAt}
                termWidth={termWidth}
              />
            ) : (
              <ToolPendingLine
                name={toolStream.name}
                startedAt={toolStream.startedAt}
                termWidth={termWidth}
              />
            )
          ) : null}

          {plan.mountTail && assistantTail ? (
            <AssistantStreamBox text={assistantTail} termWidth={termWidth} />
          ) : null}
        </Box>
      </Box>
      <TextSelectionOverlay runs={textSelection.runs} range={textSelection.range} />
      <Scrollbar
        rows={vp}
        offset={offsetFromBottom}
        total={totalRows}
        markedRow={markedRow}
        selectionBandStore={selectionBandStore}
      />
    </Box>
  );
});
