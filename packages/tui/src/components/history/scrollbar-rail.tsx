import type React from 'react';
import { memo, useSyncExternalStore } from 'react';
import { useActiveTheme } from '../../hooks/use-active-theme.js';
import { Box, Text } from '../../ink.js';
import { theme } from '../../theme.js';
import { glyphs } from '../../ui-glyphs.js';
import { scrollbarThumb } from './scrollbar-geometry.js';
import { createSelectionBandStore, type SelectionBandStore } from './selection-band-store.js';

const NO_BAND = createSelectionBandStore();

/** The right rail is three cells: spacer, selection/search marker, scrollbar. */
export const Scrollbar = memo(function Scrollbar({
  rows,
  offset,
  total,
  markedRow,
  selectionBandStore = NO_BAND,
}: {
  rows: number;
  offset: number;
  total: number;
  markedRow: number;
  selectionBandStore?: SelectionBandStore | undefined;
}): React.ReactElement {
  useActiveTheme();
  // Drag updates only this leaf, without reflowing or rerendering history cards.
  const band = useSyncExternalStore(selectionBandStore.subscribe, selectionBandStore.getSnapshot);
  const { top: thumbTop, size: thumbSize, scrollable } = scrollbarThumb(rows, offset, total);
  return (
    <Box flexDirection="column" flexShrink={0}>
      {Array.from({ length: rows }, (_, row) => {
        const thumb = scrollable && row >= thumbTop && row < thumbTop + thumbSize;
        const inBand = band !== null && row >= band.topRow && row <= band.bottomRow;
        const isHead = band !== null && row === band.headRow;
        return (
          <Text key={row}>
            {' '}
            <Text color={theme.accent}>
              {isHead ? '█' : inBand ? '▌' : row === markedRow ? '◀' : ' '}
            </Text>
            <Text color={thumb ? theme.accent : theme.borderSubtle}>
              {thumb ? glyphs.railMid : scrollable ? glyphs.dividerDot : ' '}
            </Text>
          </Text>
        );
      })}
    </Box>
  );
});
