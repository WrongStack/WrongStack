/**
 * One runtime notice the agent received, as a compact transcript row: what
 * raised it (a watch, a timer, a background process), the one-line title, and
 * the output lines folded underneath. Not a chat bubble: nobody wrote it.
 */

import type { AgentWatchNotice } from '@wrongstack/webui-protocol';
import { agentWatchNoticeLines } from '@wrongstack/webui-protocol';
import { AlarmClock, ChevronDown, ChevronRight, Eye, Terminal } from 'lucide-react';
import { useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';

const PREVIEW_LINES = 3;

export function AgentWatchSourceIcon({
  source,
  className,
}: {
  source: AgentWatchNotice['source'] | 'watch' | 'timer';
  className?: string;
}) {
  const Icon = source === 'timer' ? AlarmClock : source === 'process' ? Terminal : Eye;
  return <Icon className={cn('h-3.5 w-3.5 shrink-0', className)} aria-hidden />;
}

export function AgentWatchNoticeRow({ notice }: { notice: AgentWatchNotice }) {
  const { t } = useAppTranslation();
  const [open, setOpen] = useState(false);
  const { lines, more } = agentWatchNoticeLines(
    notice,
    open ? Number.MAX_SAFE_INTEGER : PREVIEW_LINES,
  );
  const hasBody = lines.length > 0;
  const time = new Date(notice.ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  return (
    <div
      className="ws-agent-watch-notice mx-auto my-1 w-full max-w-3xl rounded-md border border-border/50 bg-muted/20 px-2.5 py-1.5 text-xs"
      data-testid="agent-watch-notice"
      data-source={notice.source}
    >
      <div className="flex items-start gap-2">
        <AgentWatchSourceIcon source={notice.source} className="mt-0.5 text-primary" />
        <span className="shrink-0 rounded bg-primary/10 px-1.5 py-px font-mono text-[10px] text-primary">
          {t(`activity:agentWatch.source.${notice.source}`, { id: notice.handle })}
        </span>
        <span className="min-w-0 flex-1 break-words text-foreground/90">{notice.title}</span>
        <time
          className="shrink-0 tabular-nums text-muted-foreground"
          dateTime={new Date(notice.ts).toISOString()}
        >
          {time}
        </time>
      </div>
      {hasBody ? (
        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-all pl-6 font-mono text-[11px] leading-snug text-muted-foreground">
          {lines.join('\n')}
        </pre>
      ) : null}
      {hasBody && (more > 0 || open) ? (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mt-0.5 ml-6 flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
          {open
            ? t('activity:agentWatch.showLess')
            : t('activity:agentWatch.showMore', { count: more })}
        </button>
      ) : null}
    </div>
  );
}
