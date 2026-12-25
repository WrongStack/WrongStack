/**
 * Telegram platform text-formatting utilities.
 *
 * Extracted from bot.ts (card #7A-1) — pure string helpers bound to
 * Telegram's message-length platform contract, with no dependency on the
 * bot's polling, approval, or API-client machinery. Kept separate from
 * ./format.ts (event humanizers) because that module renders host events
 * while this one enforces platform limits.
 */

import type { TelegramApiMessage } from './api-client.js';

/**
 * Maximum permitted output length. Telegram rejects messages longer than
 * 4096 characters; we clamp the requested cap at this value so a
 * misconfigured caller cannot silently violate the platform contract.
 */
const MAX_TELEGRAM_MESSAGE_LENGTH = 4096;

/**
 * `text.slice(0, end)` that never ends on the high half of a surrogate pair.
 * A cut through an emoji leaves a lone surrogate — ill-formed text that goes
 * out on the wire as a bare `\ud83d`.
 */
export function sliceUtf16Safe(text: string, end: number): string {
  const safeEnd = Number.isFinite(end) ? Math.max(0, Math.floor(end)) : 0;
  const sliced = text.slice(0, safeEnd);
  const code = sliced.charCodeAt(sliced.length - 1);
  return code >= 0xd800 && code <= 0xdbff ? sliced.slice(0, -1) : sliced;
}

/**
 * Truncate text to fit Telegram's 4096-char message limit.
 * Preserves semantic boundaries in this priority order:
 *   1. Paragraph break (double newline)
 *   2. Sentence break (. ! ? followed by space/newline)
 *   3. Word break (space)
 *   4. Hard cut with ellipsis
 *
 * When a clean boundary is found, appends "…" to signal intentional truncation.
 */
export function truncateForTelegram(text: string, maxLen = 4000): string {
  // P1.8 explicit message-length contract: the caller's cap is the
  // binding contract, but it is clamped at Telegram's hard 4096-char
  // limit so a misconfigured `maxLen > 4096` cannot silently produce
  // output that the platform will reject.
  const safeMaxLen = Number.isFinite(maxLen) ? maxLen : 4000;
  const effectiveMaxLen = Math.min(safeMaxLen, MAX_TELEGRAM_MESSAGE_LENGTH);
  if (text.length <= effectiveMaxLen) return text;

  // Reserve room for truncation suffix
  const cutoff = effectiveMaxLen - 30;
  // Floor the slice at 0 so a degenerate cap (<= 0 — the config schema's
  // minimum is not actually enforced, see the module contract above) still
  // yields the 1-char "…" marker instead of passing the input through
  // unbounded, which Telegram would reject as over the 4096-char limit.
  if (cutoff <= 0) return `${sliceUtf16Safe(text, Math.max(0, effectiveMaxLen - 1))}…`;

  // 1. Paragraph boundary (double newline, suffix "\n\n…" is 3 chars)
  const paraSearchEnd = effectiveMaxLen - 3;
  const paraIdx = text.lastIndexOf('\n\n', paraSearchEnd);
  if (paraIdx > cutoff) {
    return `${text.slice(0, paraIdx)}\n\n…`;
  }

  // 2. Single newline boundary (suffix "\n…" is 2 chars)
  const nlSearchEnd = effectiveMaxLen - 2;
  const nlIdx = text.lastIndexOf('\n', nlSearchEnd);
  if (nlIdx > cutoff) {
    return `${text.slice(0, nlIdx)}\n…`;
  }

  // 3. Sentence boundary (. ! ? followed by space or newline, suffix "…" is 1 char)
  const sentenceSearchEnd = effectiveMaxLen - 1;
  const sentenceRe = /[.!?](?=\s)/g;
  let match: RegExpExecArray | null;
  let sentenceIdx = -1;
  match = sentenceRe.exec(text);
  while (match !== null) {
    if (match.index + 1 > sentenceSearchEnd) break;
    if (match.index + 1 > cutoff) sentenceIdx = match.index + 1;
    match = sentenceRe.exec(text);
  }
  if (sentenceIdx > cutoff) {
    return `${text.slice(0, sentenceIdx)}…`;
  }

  // 4. Word boundary (space, suffix " …" is 2 chars)
  const spaceSearchEnd = effectiveMaxLen - 2;
  const spaceIdx = text.lastIndexOf(' ', spaceSearchEnd);
  if (spaceIdx > cutoff) {
    return `${text.slice(0, spaceIdx)} …`;
  }

  // 5. Hard cut bounded strictly
  const hardSlice = sliceUtf16Safe(text, effectiveMaxLen - 20);
  const hardResult = `${hardSlice}…[+${text.length - hardSlice.length} chars]`;
  if (hardResult.length <= effectiveMaxLen) return hardResult;
  return `${sliceUtf16Safe(text, effectiveMaxLen - 1)}…`;
}

/**
 * The text of an incoming message. The bot does not download attachments, so
 * one is named instead: the agent can then say that it cannot see it, where an
 * unanswered photo looks like a broken bot. `undefined` for service messages
 * such as a member joining.
 */
export function incomingText(message: TelegramApiMessage): string | undefined {
  if (message.text) return message.text;
  const attachment = attachmentName(message);
  if (!attachment) return undefined;
  const note = `[${attachment}: not available, only text messages are read]`;
  return message.caption ? `${note}\n${message.caption}` : note;
}

function attachmentName(message: TelegramApiMessage): string | undefined {
  if (message.photo) return 'Photo';
  if (message.voice) return 'Voice message';
  if (message.video || message.video_note) return 'Video';
  if (message.audio) return 'Audio file';
  if (message.document) {
    const name = message.document.file_name;
    return name ? `File "${name}"` : 'File';
  }
  if (message.sticker) return `Sticker ${message.sticker.emoji ?? ''}`.trimEnd();
  if (message.location) return 'Location';
  if (message.contact) return 'Contact';
  return message.poll ? 'Poll' : undefined;
}

/**
 * Escape text for Telegram's MarkdownV2 parse mode. The Bot API requires every
 * `_ * [ ] ( ) ~ \` > # + - = | { } . !` (and `\` itself) outside an entity to
 * be backslash-escaped; one bare `.` makes sendMessage fail with "can't parse
 * entities". Mirrors the HTML mode, which escapes the whole text as literal.
 */
export function escapeMarkdownV2(text: string): string {
  return text.replace(/[\\_*[\]()~`>#+\-=|{}.!]/g, '\\$&');
}

/**
 * Escape HTML special chars for Telegram's HTML parse mode.
 */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
