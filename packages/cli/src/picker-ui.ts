import type { ResolvedProvider } from '@wrongstack/contracts/types';
import { color, stripAnsi } from '@wrongstack/core/utils';
import stringWidth from 'string-width';

export const theme = {
  accent: color.amber,
  chrome: color.gray,
  cursor: (s: string): string => color.amber(color.bold(s)),
  ctx: color.cyan,
  cost: color.green,
  caps: color.magenta,
};

const BOX = {
  tl: '╭',
  tr: '╮',
  bl: '╰',
  br: '╯',
  h: '─',
  v: '│',
} as const;

const PICKER_MIN_WIDTH = 74;
const PICKER_MAX_WIDTH = 100;

function pickerWidth(): number {
  const cols = process.stdout.columns;
  if (typeof cols !== 'number' || !Number.isFinite(cols) || cols <= 0) {
    return PICKER_MIN_WIDTH;
  }
  return Math.max(2, Math.min(PICKER_MAX_WIDTH, Math.floor(cols) - 2));
}

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

// Query fields keep the suffix next to the caret; normal rows keep their prefix.
export function clip(text: string, width: number, tail = false): string {
  if (width <= 0) return '';
  if (stringWidth(text) <= width) return text;
  const plain = stripAnsi(text);
  const parts = graphemes.segment(plain);
  let offset = tail ? plain.length : 0;
  let remaining = width - 1;
  while (remaining > 0) {
    const part = parts.containing(tail ? offset - 1 : offset);
    if (!part) break;
    remaining -= stringWidth(part.segment);
    if (remaining < 0) break;
    offset = tail ? part.index : part.index + part.segment.length;
  }
  return tail ? '…' + plain.slice(offset) : plain.slice(0, offset) + '…';
}

export function padVisible(s: string, width: number): string {
  const visible = clip(s, width);
  return visible + ' '.repeat(Math.max(0, width - stringWidth(visible)));
}

export function boxTop(title: string): string {
  const width = pickerWidth();
  const label = clip(` ${title} `, width - 1);
  const pad = width - stringWidth(label) - 1;
  return theme.chrome(
    `${BOX.tl}${BOX.h}${theme.accent(color.bold(label))}${theme.chrome(BOX.h.repeat(pad))}${BOX.tr}`,
  );
}

export function boxBottom(): string {
  return theme.chrome(`${BOX.bl}${BOX.h.repeat(pickerWidth())}${BOX.br}`);
}

export function boxRow(content: string, compact?: string): string {
  const width = pickerWidth() - 2;
  const text = compact !== undefined && stringWidth(content) > width ? compact : content;
  return `${theme.chrome(BOX.v)} ${padVisible(text, width)} ${theme.chrome(BOX.v)}`;
}

export function queryRow(label: string, query: string): string {
  const room = pickerWidth() - 3; // side padding and caret
  const prefix =
    room >= label.length + 9
      ? theme.accent('❯') + ' ' + color.dim(label) + ' '
      : room >= 4
        ? '❯ '
        : '';
  const caret = query ? color.dim('▏') : theme.cursor('▏');
  return boxRow(prefix + clip(query, room - stringWidth(prefix), true) + caret);
}

export function boxDivider(): string {
  return theme.chrome(`${BOX.v}${BOX.h.repeat(pickerWidth())}${BOX.v}`);
}

export function keyHints(pairs: Array<[string, string]>): string {
  const full = pairs
    .map(([k, label]) => theme.accent(k) + ' ' + color.dim(label))
    .join(color.dim(' · '));
  if (stringWidth(full) <= pickerWidth() - 2) return full;
  return pairs.map(([key]) => theme.accent(key === 'Ctrl+C' ? '^C' : key)).join(' ');
}

const CODEX_PROVIDER_ID = 'openai-codex';
const CODEX_PICKER_HEADER = 'Select Model and Effort';
const CODEX_LEGACY_NOTE =
  'Access legacy models by running `wstack -m <model_name>` or in your `config.json`.';

export function codexPickerPreamble(provider: ResolvedProvider): string {
  if (provider.id !== CODEX_PROVIDER_ID) return '';
  return `  ${color.bold(CODEX_PICKER_HEADER)}\n${color.dim(`  ${CODEX_LEGACY_NOTE}`)}\n\n`;
}
