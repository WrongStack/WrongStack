import { type RefObject, useMemo, useRef } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { ChatMessage } from './engine-state';
import type { useMessagePins } from './message-pins';
import { PromptRail } from './PromptRail';
import {
  type PromptRailEntry,
  promptAt,
  promptRailEntries,
  sameEntries,
} from './prompt-rail-model';
import type { TranscriptHandle } from './transcript-reading-position';

/** Leader-only saved positions, independent of which worker is being inspected. */
export function TranscriptPins({
  messages,
  pins,
  onReveal,
}: {
  messages: readonly ChatMessage[];
  pins: ReturnType<typeof useMessagePins>;
  onReveal: (index: number) => void;
}) {
  const { t } = useDesktopText();
  if (!pins.ids.length) return null;
  return (
    <details className="transcript-pins">
      <summary>{t('messagePins.list', { count: pins.ids.length })}</summary>
      {pins.ids.map((messageId) => {
        const index = messages.findIndex((message) => message.id === messageId);
        return (
          <div key={messageId}>
            <button
              type="button"
              className="button secondary"
              disabled={index < 0}
              onClick={() => onReveal(index)}
            >
              {index < 0 ? t('messagePins.unavailable') : messages[index]?.text.slice(0, 120)}
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => pins.toggle(messageId)}
            >
              {t('messagePins.unpin')}
            </button>
          </div>
        );
      })}
    </details>
  );
}

/** The leader conversation's prompt rail; `messages` is exactly what the transcript list shows. */
export function TranscriptPromptRail({
  messages,
  transcript,
  onJump,
}: {
  messages: readonly ChatMessage[];
  transcript: RefObject<TranscriptHandle | null>;
  onJump: (index: number) => void;
}) {
  const { t } = useDesktopText();
  // Streaming rewrites the message list on every chunk; the prompts themselves rarely change.
  const stable = useRef<PromptRailEntry[]>([]);
  const entries = useMemo(() => {
    const next = promptRailEntries(messages);
    if (!sameEntries(stable.current, next)) stable.current = next;
    return stable.current;
  }, [messages]);
  return (
    <PromptRail
      entries={entries}
      locate={() => {
        const reading = transcript.current?.readingIndex();
        return reading ? promptAt(entries, reading.index, reading.atEnd) : -1;
      }}
      onJump={(entry) => onJump(entry.target)}
      label={t('promptRail.label')}
      tickLabel={(n) => t('promptRail.tick', { n })}
      emptyPreview={t('promptRail.attachmentOnly')}
    />
  );
}
