import { displayWidth } from '../../terminal-width.js';

/** Reserved id for inspecting partial output that has no retained entry yet. */
export const LIVE_TOOL_INSPECT_ID = -1;

export const INSPECT_ICON = '⌕';
export const INSPECT_PREFIX = ` ${INSPECT_ICON} `;
export const TOOL_CARD_INDENT = '   ';
export const TOOL_INSPECT_COL = displayWidth(' ');

/** Each view control has one forgiving trailing cell and one dead cell. */
export const VIEW_CONTROL_LESS = '▲  ';
export const VIEW_CONTROL_MORE = '▼  ';
export const VIEW_CONTROL_PREFIX = `${VIEW_CONTROL_LESS}${VIEW_CONTROL_MORE}`;
const VIEW_CONTROL_HIT_WIDTH = 2;

const lessCol = displayWidth(INSPECT_PREFIX);
const moreCol = lessCol + displayWidth(VIEW_CONTROL_LESS);

export function toolViewDeltaAt(col: number): -1 | 1 | null {
  if (col >= lessCol && col < lessCol + VIEW_CONTROL_HIT_WIDTH) return -1;
  if (col >= moreCol && col < moreCol + VIEW_CONTROL_HIT_WIDTH) return 1;
  return null;
}
