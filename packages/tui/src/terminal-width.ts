import stringWidth from 'string-width';

/**
 * Terminal-column measurement helpers.
 *
 * JavaScript string length counts UTF-16 code units, not terminal cells. That
 * is especially visible in status bars: emoji are normally two columns,
 * combining marks are zero columns, and Nerd Font private-use glyphs are one.
 * Keep chrome layout on this small, ANSI-aware primitive instead of `.length`.
 */

const ANSI_RE = /\x1b\[[0-?]*[ -/]*[@-~]/g;

/**
 * Kept byte-identical to `@wrongstack/core`'s `terminal-sanitize.ts`, which is
 * the security-owning copy — this one exists only because the TUI measures
 * layout below that package in the dependency graph.
 *
 * The lazy `[\s\S]*?` these replace was quadratic: 256 KiB of unterminated
 * `ESC ]` introducers cost 12.5 seconds, and this copy is on the status-bar
 * and width-measurement path, so it froze rendering rather than a prompt.
 * A negated class finds the same terminator without backtracking (0.5 ms on
 * the same input); the bound caps a body that never terminates.
 */
const MAX_STRING_BODY = 4096;
const ANSI_OSC_RE = new RegExp(
  `\\x1b\\][^\\x07\\x1b]{0,${MAX_STRING_BODY}}(?:\\x07|\\x1b\\\\)`,
  'g',
);
const ANSI_CONTROL_STRING_RE = new RegExp(
  `\\x1b[P^_X][^\\x1b]{0,${MAX_STRING_BODY}}\\x1b\\\\`,
  'g',
);
/** 8-bit forms of the escape introducers (`\x9b` is CSI); some terminals obey them. */
const ANSI_C1_RE = /[\x80-\x9f]/g;
const ANSI_ESCAPE_RE = /\x1b[ -/]*[@-~]/g;
/**
 * Unicode bidi and zero-width formatting controls — the "Trojan Source" class.
 *
 * They are legal characters, so the printable-character filter below keeps
 * them: U+202E renders `\u202Egnp.exe` as `exe.png`, and U+200B/U+200D hide a
 * character boundary outright. In the TUI that text is tool output, a diff and
 * the confirmation prompt, so the rendered string would differ from the one
 * being approved. Mirrors `BIDI_AND_ZERO_WIDTH_RE` in
 * `@wrongstack/core`'s terminal-sanitize.ts (the security-owning copy); this
 * package sits below core in the dependency graph, so the set is repeated
 * rather than imported — keep the two definitions identical.
 *
 * One TUI-only difference: inside an emoji grapheme (👨‍👩‍👧‍👦, ❤️, tag
 * flags) the joiners, variation selectors and tag characters are part of the
 * visible glyph, so they are kept there. Bidi controls are removed everywhere.
 */
const BIDI_AND_ZERO_WIDTH_RE = /[\p{Bidi_Control}\p{Default_Ignorable_Code_Point}]/gu;
const BIDI_CONTROL_RE = /\p{Bidi_Control}/gu;
const PICTOGRAPHIC_RE = /\p{Extended_Pictographic}/u;
const HAS_ZERO_WIDTH_RE = /[\p{Bidi_Control}\p{Default_Ignorable_Code_Point}]/u;

function stripZeroWidthOutsideEmoji(value: string): string {
  if (!HAS_ZERO_WIDTH_RE.test(value)) return value;
  let out = '';
  for (const { segment } of GRAPHEME_SEGMENTER.segment(value)) {
    out += PICTOGRAPHIC_RE.test(segment) ? segment : segment.replace(BIDI_AND_ZERO_WIDTH_RE, '');
  }
  return out;
}
const GRAPHEME_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const LIGATURE_PAIRS = new Set(['->', '<-', '=>', '<=', '>=', '!=', '==', '~>', '<~']);
const LIGATURE_SEPARATOR = ' ';

export function stripAnsi(value: string): string {
  // Order matters: a removed character must not join its neighbours into a new
  // sequence. C1 goes first (`ESC \x80 [31m`), and no ESC is left at the end
  // (`ESC ESC c c` would become `ESC c`, a full terminal reset).
  return value
    .replace(ANSI_C1_RE, '')
    .replace(ANSI_OSC_RE, '')
    .replace(ANSI_CONTROL_STRING_RE, '')
    .replace(ANSI_RE, '')
    .replace(ANSI_ESCAPE_RE, '')
    .replaceAll('\x1b', '');
}

/**
 * Prevent programming-font ligatures with a visible, measured separator.
 * Ink's painter allocates at least one cell even for zero-width code points,
 * so U+200B/U+200C would make Yoga and the output grid disagree.
 */
export function breakTerminalLigatures(value: string): string {
  if (!/[-<=>!~]/.test(value)) return value;
  let safe = '';
  let previous = '';
  for (const char of value) {
    if (previous && LIGATURE_PAIRS.has(`${previous}${char}`)) safe += LIGATURE_SEPARATOR;
    safe += char;
    previous = char;
  }
  return safe;
}

/**
 * Convert untrusted command/tool text into terminal-safe printable content.
 *
 * Ink measures control characters differently from a physical terminal: a
 * literal tab is effectively zero-width to Yoga but expands to the next tab
 * stop when Windows Terminal receives it. Cursor/erase escape sequences are
 * worse because they can paint outside the component that owns the text.
 * Normalize tabs to a small fixed separator, remove terminal escapes, and
 * retain only printable characters plus newlines before layout is measured.
 */
export function sanitizeTerminalText(value: string, tabWidth = 2): string {
  const tab = ' '.repeat(
    Number.isFinite(tabWidth) ? Math.max(1, Math.min(8, Math.floor(tabWidth))) : 2,
  );
  const withoutEscapes = value
    .replace(ANSI_OSC_RE, '')
    .replace(ANSI_CONTROL_STRING_RE, '')
    .replace(ANSI_RE, '')
    .replace(ANSI_ESCAPE_RE, '')
    .replace(BIDI_CONTROL_RE, '');
  const withoutInvisible = stripZeroWidthOutsideEmoji(withoutEscapes)
    .replace(/\t/g, tab)
    .replace(/\r/g, '');

  let safe = '';
  for (const char of withoutInvisible) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\n' || (code >= 0x20 && code !== 0x7f && !(code >= 0x80 && code <= 0x9f))) {
      safe += char;
    }
  }
  return safe;
}

export function displayWidth(value: string): number {
  // Ink 7 measures and paints with string-width 8. Keeping the application on
  // the same implementation prevents Yoga allocation and physical output from
  // disagreeing for emoji clusters, CJK, combining marks and zero-width text.
  return stringWidth(value);
}

/** As much of the ellipsis as the width allows. */
function fitEllipsis(ellipsis: string, maxWidth: number): string {
  let out = '';
  let used = 0;
  for (const { segment } of GRAPHEME_SEGMENTER.segment(ellipsis)) {
    used += displayWidth(segment);
    if (used > maxWidth) break;
    out += segment;
  }
  return out;
}

export function truncateDisplay(value: string, maxWidth: number, ellipsis = '…'): string {
  if (Number.isNaN(maxWidth) || maxWidth <= 0) return '';
  if (displayWidth(value) <= maxWidth) return value;
  const ellipsisWidth = displayWidth(ellipsis);
  if (ellipsisWidth >= maxWidth) return fitEllipsis(ellipsis, maxWidth);
  let out = '';
  let used = 0;
  for (const { segment } of GRAPHEME_SEGMENTER.segment(value)) {
    const segmentWidth = displayWidth(segment);
    if (used + segmentWidth + ellipsisWidth > maxWidth) break;
    out += segment;
    used += segmentWidth;
  }
  return `${out}${ellipsis}`;
}

export function truncateDisplayStart(value: string, maxWidth: number, ellipsis = '…'): string {
  if (Number.isNaN(maxWidth) || maxWidth <= 0) return '';
  if (displayWidth(value) <= maxWidth) return value;
  const ellipsisWidth = displayWidth(ellipsis);
  if (ellipsisWidth >= maxWidth) return fitEllipsis(ellipsis, maxWidth);
  // Search context can be a whole tool-result line. Walk only the visible
  // suffix instead of materializing a segment object for every character.
  const segments = GRAPHEME_SEGMENTER.segment(value);
  let start = value.length;
  let used = ellipsisWidth;
  while (start > 0) {
    const part = segments.containing(start - 1);
    if (!part) break;
    used += displayWidth(part.segment);
    if (used > maxWidth) break;
    start = part.index;
  }
  return `${ellipsis}${value.slice(start)}`;
}

/** Split without bisecting a grapheme cluster; input is expected to be ANSI-free. */
export function splitDisplay(value: string, maxWidth: number): [head: string, tail: string] {
  if (Number.isNaN(maxWidth) || maxWidth <= 0) return ['', value];
  let end = 0;
  let used = 0;
  for (const { segment, index } of GRAPHEME_SEGMENTER.segment(value)) {
    const segmentWidth = displayWidth(segment);
    if (used + segmentWidth > maxWidth) break;
    used += segmentWidth;
    end = index + segment.length;
  }
  return [value.slice(0, end), value.slice(end)];
}

export function padDisplayEnd(value: string, width: number): string {
  if (!Number.isFinite(width)) return value;
  return `${value}${' '.repeat(Math.max(0, Math.floor(width) - displayWidth(value)))}`;
}

/**
 * One-line frame rule of exactly `width` display columns for `width >= 6`
 * (labels are truncated to fit; the auxiliary right label yields first).
 * Narrower widths degrade to bare corners narrower than `width`.
 */
export function frameRule(
  width: number,
  leftLabel: string,
  rightLabel = '',
  edge: 'top' | 'bottom' = 'top',
): string {
  const leftCorner = edge === 'top' ? '╭' : '╰';
  const rightCorner = edge === 'top' ? '╮' : '╯';
  // Degenerate: below 6 columns no labeled rule fits (`╭─ x ─╮` needs 6).
  if (!Number.isFinite(width) || width < 6) {
    return `${leftCorner}${rightCorner}`.slice(
      0,
      Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0,
    );
  }

  const available = width - 2;
  const leftTrimmed = leftLabel.trim();
  const rightTrimmed = rightLabel.trim();
  let left = truncateDisplay(leftTrimmed, Math.max(1, Math.floor(available * 0.62)));
  // The right label is bounded by its own 30% budget AND by the room the left
  // label leaves: labels plus their 3+3 bookend columns must fit `available`
  // or the fill clamps to zero and the rule overflows `width`.
  const rightBudget = rightTrimmed
    ? Math.min(
        displayWidth(rightTrimmed),
        Math.floor(available * 0.3),
        Math.max(0, available - displayWidth(left) - 6),
      )
    : 0;
  const right = rightBudget > 0 ? truncateDisplay(rightTrimmed, rightBudget) : '';
  // Left keeps priority, but its own bookends still have to fit beside the
  // rendered right label (or alone, when the right label was dropped).
  const leftRoom = available - (right ? displayWidth(right) + 3 : 0) - 3;
  if (displayWidth(left) > leftRoom) {
    left = truncateDisplay(leftTrimmed, Math.max(1, leftRoom));
  }
  const prefix = left ? `─ ${left} ` : '';
  const suffix = right ? ` ${right} ─` : '';
  const fill = '─'.repeat(Math.max(0, available - displayWidth(prefix) - displayWidth(suffix)));
  return `${leftCorner}${prefix}${fill}${suffix}${rightCorner}`;
}

/**
 * Structural split of a top/bottom frame rule that reserves — but does not
 * render — the right-hand label slot. Unlike {@link frameRule} (which bakes the
 * right label into a single string), this returns the rule as `head` + `tail`
 * with a fixed-width gap of `reservedRightWidth` columns between them, so a
 * caller can render an animated / per-glyph-colored chip into that gap while
 * keeping the total rule width identical to `frameRule`.
 *
 * Geometry mirrors `frameRule` exactly:
 *   `head` = `╭─ {left} ` + fill + one leading space of the suffix
 *   gap    = `reservedRightWidth` columns (caller fills these)
 *   `tail` = ` ─` + right corner
 *
 * Invariant: `displayWidth(head) + reservedRightWidth + displayWidth(tail) === width`
 * for every renderable geometry — any `width ≥ 6` with no slot, and any
 * `width ≥ reservedRightWidth + 9` with one (the label prefix needs its
 * `─ ` / ` ` bookends beside the slot). Narrower widths or oversized slots
 * degrade to bare corners. The chip's live content — spinner, rolling word,
 * growing dots — must still be padded to exactly `reservedRightWidth` by
 * the caller so the right corner never jitters.
 */
export function frameRuleParts(
  width: number,
  leftLabel: string,
  reservedRightWidth: number,
  edge: 'top' | 'bottom' = 'top',
): { head: string; tail: string } {
  const leftCorner = edge === 'top' ? '╭' : '╰';
  const rightCorner = edge === 'top' ? '╮' : '╯';
  // Degenerate: below 6 columns no labeled rule fits — bare corners, no slot.
  if (!Number.isFinite(width) || width < 6) {
    return {
      head: `${leftCorner}${rightCorner}`.slice(
        0,
        Number.isFinite(width) ? Math.max(0, Math.floor(width)) : 0,
      ),
      tail: '',
    };
  }

  const available = width - 2;
  const reserved = Math.max(0, reservedRightWidth);
  // The reserved slot and its ` ─` bookends (3 cols) share `available` with
  // the label prefix, so the label budget must clamp to the room that
  // actually remains — otherwise the FILL below clamps to zero instead and
  // head + reserved + tail overflows `width`, breaking the invariant.
  const reservedChrome = reserved > 0 ? reserved + 3 : 0;
  const left = truncateDisplay(
    leftLabel.trim(),
    Math.max(1, Math.min(Math.floor(available * 0.62), available - reservedChrome - 3)),
  );
  const prefix = left ? `─ ${left} ` : '';
  // Suffix shape when a slot is reserved: ` {reserved} ─` → width reserved + 3.
  const suffixWidth = reservedChrome;
  const fill = '─'.repeat(Math.max(0, available - displayWidth(prefix) - suffixWidth));
  if (reserved <= 0) {
    // No reserved slot — behaves like frameRule with an empty right label.
    return { head: `${leftCorner}${prefix}${fill}`, tail: `${rightCorner}` };
  }
  return {
    head: `${leftCorner}${prefix}${fill} `,
    tail: ` ─${rightCorner}`,
  };
}
