import { type RefObject, useMemo, useRef } from 'react';
import type { VListHandle } from 'virtua';
import { useAppTranslation } from '@/i18n';
import { BUG_HUNT_MODE_LABELS } from '@/lib/bug-hunt-message';
import { PERF_RUN_MODE_LABELS } from '@/lib/perf-run-message';
import type { ChatMessage } from '@/stores';
import { PromptRail } from './PromptRail';
import { type PromptRailEntry, promptAt, promptRailEntries, sameEntries } from './prompt-rail';
import type { ChatRow } from './utils';

/** The leader transcript's prompt rail; `rows` are exactly the VList's rows. */
export function ChatPromptRail({
  rows,
  list,
  onJump,
}: {
  rows: readonly ChatRow[];
  list: RefObject<VListHandle | null>;
  onJump: (row: number) => void;
}) {
  const { t } = useAppTranslation();
  // Streaming rewrites the rows on every chunk; the prompts themselves rarely change.
  const stable = useRef<PromptRailEntry[]>([]);
  const entries = useMemo(() => {
    // Built-in rounds print a card instead of their instruction; the tooltip names the card.
    const describe = (message: ChatMessage) => {
      if (message.bugHunt) {
        const mode = message.bugHunt.mode;
        const title =
          mode && mode !== 'bughunt'
            ? BUG_HUNT_MODE_LABELS[mode]
            : t('activity:message.bugHunterTitle');
        return message.bugHunt.scope ? `${title} · ${message.bugHunt.scope}` : title;
      }
      if (message.perfRun) {
        const title = PERF_RUN_MODE_LABELS[message.perfRun.mode];
        return message.perfRun.scope ? `${title} · ${message.perfRun.scope}` : title;
      }
      return message.content;
    };
    const next = promptRailEntries(rows, describe);
    if (!sameEntries(stable.current, next)) stable.current = next;
    return stable.current;
  }, [rows, t]);
  return (
    <PromptRail
      entries={entries}
      locate={() => {
        const view = list.current;
        if (!view) return -1;
        const atEnd = view.scrollSize - view.scrollOffset - view.viewportSize < 48;
        return promptAt(entries, view.findItemIndex(view.scrollOffset + 1), atEnd);
      }}
      onJump={(entry) => onJump(entry.target)}
      label={t('chat:promptRail.label')}
      tickLabel={(n) => t('chat:promptRail.tick', { n })}
      emptyPreview={t('chat:promptRail.attachmentOnly')}
    />
  );
}
