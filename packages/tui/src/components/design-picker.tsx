import { panelChrome, panelFocus, PanelHint, PanelTitle } from './panel-chrome.js';
import type { DesignKitEntry } from '@wrongstack/contracts/types';
import type React from 'react';
import { useTerminalSize } from '../hooks/use-terminal-size.js';
import { useWindowedPicker } from '../hooks/use-windowed-picker.js';
import { Box, Text } from '../ink.js';

interface DesignPickerProps {
  kits: DesignKitEntry[];
  selected: number;
  stack: string;
  /**
   * Measured vertical budget for the whole picker box (terminal rows minus
   * status bar, input, and margins — see `pickerMaxRows` in app-view.tsx).
   * When provided the window math uses it instead of the
   * `rows - shellReservedRows` guess, which under-reserves whenever the
   * status bar or input bar grows — the same overflow class the resume
   * panel had before it consumed this budget.
   */
  maxRows?: number | undefined;
}

/**
 * Design Studio kit picker overlay (opened by `/design`). Presentational only —
 * navigation/selection state lives in the reducer; Enter runs `/design <id>
 * <stack>` through the normal submit path, which pins the kit + loads its spec.
 *
 * Windowed via {@link useWindowedPicker} so 50+ installed kits stay
 * navigable on small terminals.
 */
export function DesignPicker({
  kits,
  selected,
  stack,
  maxRows,
}: DesignPickerProps): React.ReactElement {
  const { columns } = useTerminalSize();
  const { start, end, hasAbove, hasBelow } = useWindowedPicker({
    total: kits.length,
    selected,
    chromeRows: 4,
    // 2 marker slots — the `… more above/below` rows render below the header
    // and hint but were never counted in the chrome, so a windowed list
    // overflowed its own budget by 2 rows on short terminals.
    markerRows: 2,
    maxRows,
  });
  const visibleKits = kits.slice(start, end);
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={panelChrome.border} paddingX={1}>
      <PanelTitle selected={selected} total={kits.length}>
        Design Studio · pick a kit
      </PanelTitle>
      <PanelHint width={columns - 4}>
        {columns < 80
          ? '↑↓ · ←→ stack · Enter apply · Esc'
          : `↑/↓ navigate · ←/→ stack:${stack} · Enter apply · Esc cancel`}
      </PanelHint>
      {kits.length === 0 ? (
        <Text dimColor>No design kits installed.</Text>
      ) : (
        <>
          {hasAbove ? <Text dimColor> … {start} more above</Text> : null}
          {visibleKits.map((kit, j) => {
            const i = start + j;
            return (
              <Box key={kit.id} flexDirection="column">
                <Text
                  wrap="truncate-end"
                  {...panelFocus(i === selected)}
                  {...(i === selected ? { color: panelChrome.focus } : {})}
                >
                  {i === selected ? '› ' : '  '}
                  <Text bold>{kit.id.padEnd(20)}</Text>
                  <Text dimColor>{kit.aesthetic}</Text>
                </Text>
              </Box>
            );
          })}
          {hasBelow ? <Text dimColor> … {kits.length - end} more below</Text> : null}
        </>
      )}
    </Box>
  );
}
