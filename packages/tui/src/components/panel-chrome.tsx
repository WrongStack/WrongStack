import { glyphs, glyphSet } from '../ui-glyphs.js';
import { Children, type ReactNode } from 'react';
import { Box, Text } from '../ink.js';
import {
  displayWidth,
  sanitizeTerminalText,
  truncateDisplay,
  truncateDisplayStart,
} from '../terminal-width.js';
import { theme } from '../theme.js';
import { mixHexColors } from '../theme-utils.js';

/** Preserve the version or variant at the end of long, namespaced ids. */
export function fitPanelId(id: string, width: number): string {
  if (displayWidth(id) <= width) return id;
  // Give a final version or environment name room to stay intact when
  // it fits alongside at least a third of the original prefix.
  const tail = id.slice(
    Math.max(id.lastIndexOf('-'), id.lastIndexOf('/'), id.lastIndexOf('_')) + 1,
  );
  const headRoom = Math.max(
    Math.floor(width / 3),
    Math.min(Math.floor(width * 0.43), width - displayWidth(tail) - 1),
  );
  const head = truncateDisplay(id, headRoom, '');
  return head + truncateDisplayStart(id, width - displayWidth(head));
}

/** Keep the action and the distinguishing end of a long title together. */
export function fitPanelPhrase(value: string, width: number): string {
  const text = sanitizeTerminalText(value).replace(/\s+/gu, ' ').trim();
  if (displayWidth(text) <= width) return text;
  const words = text.split(' ');
  let head = words[0] ?? '';
  let tail = words.at(-1) ?? '';
  let room = width - displayWidth(head + ' … ' + tail);
  if (words.length < 3 || room < 0) return fitPanelId(text, width);
  let left = 1;
  let right = words.length - 2;
  while (left <= right) {
    const first = words[left]!;
    const last = words[right]!;
    const a = displayWidth(first) + 1;
    const b = displayWidth(last) + 1;
    if (a > room && b > room) break;
    if (a <= room && (b > room || displayWidth(head) <= displayWidth(tail))) {
      head += ' ' + first;
      room -= a;
      left++;
    } else {
      tail = last + ' ' + tail;
      room -= b;
      right--;
    }
  }
  return head + ' … ' + tail;
}

export const panelIcons = glyphs === glyphSet('nerd') || glyphs === glyphSet('unicode');

/** Read the live palette when rendering, including during theme previews. */
export const panelChrome = {
  get border() {
    return theme.borderDefault;
  },
  get focus() {
    return theme.accent;
  },
};

/** Keep the cursor and reverse video as non-colour cues on basic terminals. */
export function panelFocus(selected: boolean) {
  if (!selected) return {};
  return theme.supportsBackground
    ? { backgroundColor: mixHexColors(theme.accent, theme.surface, 0.16) }
    : { inverse: true };
}

export function PanelTitle({
  children,
  color = theme.accent,
  icon,
  selected,
  total,
}: {
  children: ReactNode;
  color?: string;
  icon?: string;
  selected?: number;
  total?: number;
}) {
  const title = (
    <Text bold color={color} wrap="truncate-end">
      {panelIcons && icon ? icon.trim() + ' ' : ''}
      {children}
    </Text>
  );
  if (!total || total < 2 || selected == null || selected < 0 || selected >= total) return title;
  return (
    <Box height={1} flexShrink={0} overflow="hidden">
      <Box flexGrow={1} flexShrink={1}>
        {title}
      </Box>
      <Box flexShrink={0}>
        <Text color={theme.textMuted}>
          {' '}
          {selected + 1}/{total}
        </Text>
      </Box>
    </Box>
  );
}

// Highlight the shortcut, keeping the action and status copy secondary.
const shortcut =
  /^(↑\/?↓|←\/?→|Enter(?:\/Tab)?|Tab|Esc|Space|PgUp\/Dn|Ctrl\+\w|[a-zA-Z/])(?=\s|$)/u;

export function PanelHint({
  children,
  width,
}: {
  children: ReactNode;
  width?: number | undefined;
}) {
  const parts = Children.toArray(children);
  if (!parts.every((part) => typeof part === 'string' || typeof part === 'number')) {
    return (
      <Text color={theme.textSecondary} wrap="truncate-end">
        {children}
      </Text>
    );
  }
  const text = parts.join('');
  let hints = text.split(' · ');
  // Only abbreviate an action list. Never abbreviate mixed status or confirmation copy.
  if (
    width &&
    width > 0 &&
    displayWidth(text) > width &&
    hints.length > 1 &&
    hints.every((h) => shortcut.test(h))
  ) {
    const keys = hints.map((h) => h.split(' ')[0] ?? '');
    const concise = hints.map((hint, i) => (hint.startsWith('Enter ') ? hint : (keys[i] ?? hint)));
    const priority = keys.filter((key) => key.startsWith('Enter') || key === 'Esc');
    hints =
      [concise, keys, priority].find(
        (list) => list.length && displayWidth(list.join(' · ')) <= width,
      ) ?? (keys.includes('Esc') ? ['Esc'] : keys);
  }
  return (
    <Text color={theme.textSecondary} wrap="truncate-end">
      {hints.map((hint, i) => {
        const key = shortcut.exec(hint)?.[0];
        return (
          <Text key={i}>
            {i > 0 ? <Text color={theme.textMuted}> · </Text> : null}
            {key ? (
              <Text bold color={theme.textPrimary}>
                {key}
              </Text>
            ) : null}
            {hint.slice(key?.length ?? 0)}
          </Text>
        );
      })}
    </Text>
  );
}
