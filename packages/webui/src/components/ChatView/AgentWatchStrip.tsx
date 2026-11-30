/**
 * AgentWatchStrip — what this tab's agent is waiting to be told about, above
 * the composer.
 *
 * One chip per active `process_watch` (a command whose output lines become
 * notices) and `session_wakeup` timer, with the time left: a watch's lifetime
 * or a timer's next fire. A chip opens the notices that watch or timer has
 * raised so far and a Stop button; stopping is the user's, and the agent is
 * told without being woken.
 *
 * Fed by `agent_watch.snapshot` (sent only when the set changes, asked for on
 * connect) and `agent_watch.notice`; the countdown ticks locally.
 */

import {
  type AgentWatchEntry,
  agentWatchesForSession,
  agentWatchNoticeLines,
  formatAgentWatchRemaining,
} from '@wrongstack/webui-protocol';
import { ChevronDown, ChevronUp, Square } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { useActiveSessionId, useConfigStore } from '@/stores';
import { useAgentWatchStore } from '@/stores/agent-watch-store';
import { confirmModal } from '../ConfirmModal';
import { AgentWatchSourceIcon } from './AgentWatchNoticeRow';

const TICK_MS = 1000;
const PANEL_NOTICES = 8;

function entryKey(entry: Pick<AgentWatchEntry, 'kind' | 'id'>): string {
  return `${entry.kind}:${entry.id}`;
}

export function AgentWatchStrip(): React.ReactElement | null {
  const { t } = useAppTranslation();
  const ws = useWebSocket();
  const sessionId = useActiveSessionId();
  const wsConnected = useConfigStore((s) => s.wsConnected);
  const allEntries = useAgentWatchStore((s) => s.entries);
  const sessionNotices = useAgentWatchStore((s) => (sessionId ? s.notices[sessionId] : undefined));
  const entries = useMemo(
    () => agentWatchesForSession(allEntries, sessionId ?? undefined),
    [allEntries, sessionId],
  );
  const [openKey, setOpenKey] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());

  // The snapshot is pushed on every change; ask once per connection for the
  // set that existed before this page loaded.
  useEffect(() => {
    if (!wsConnected || !ws.client?.isConnected) return;
    const payload = ws.client.withSession?.({}) ?? (sessionId ? { sessionId } : {});
    ws.client.send?.({ type: 'agent_watch.list', payload });
  }, [wsConnected, ws.client, sessionId]);

  useEffect(() => {
    if (entries.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [entries.length]);

  useEffect(() => {
    if (openKey !== undefined && !entries.some((e) => entryKey(e) === openKey)) {
      setOpenKey(undefined);
    }
  }, [entries, openKey]);

  const stop = useCallback(
    async (entry: AgentWatchEntry) => {
      const ok = await confirmModal({
        title: t(`activity:agentWatch.stopTitle.${entry.kind}`, { id: entry.id }),
        message: t(`activity:agentWatch.stopBody.${entry.kind}`, { label: entry.label }),
        confirmLabel: t('activity:agentWatch.stop'),
        danger: entry.kind === 'watch',
      });
      if (!ok) return;
      const base = { kind: entry.kind, id: entry.id };
      const payload = ws.client.withSession?.(base) ?? (sessionId ? { ...base, sessionId } : base);
      ws.client.send?.({ type: 'agent_watch.stop', payload });
    },
    [t, ws.client, sessionId],
  );

  if (entries.length === 0) return null;
  const open = entries.find((e) => entryKey(e) === openKey);
  const openNotices = open
    ? (sessionNotices ?? [])
        .filter((n) => n.handle === open.id && n.source === open.kind)
        .slice(-PANEL_NOTICES)
    : [];

  return (
    <div
      className="ws-agent-watch-strip mb-1.5 flex flex-col gap-1"
      data-testid="agent-watch-strip"
    >
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="font-medium uppercase tracking-wide text-muted-foreground/70">
          {t('activity:agentWatch.stripLabel')}
        </span>
        {entries.map((entry) => {
          const key = entryKey(entry);
          const active = key === openKey;
          const remaining = formatAgentWatchRemaining(entry.until, now);
          return (
            <button
              key={key}
              type="button"
              aria-expanded={active}
              title={entry.kind === 'watch' ? (entry.command ?? entry.label) : entry.label}
              aria-label={t(`activity:agentWatch.chip.${entry.kind}`, {
                label: entry.label,
                remaining,
              })}
              onClick={() => setOpenKey(active ? undefined : key)}
              className={cn(
                'flex max-w-[18rem] items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors',
                active
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-info/30 bg-info/5 text-info hover:bg-info/10',
              )}
            >
              <AgentWatchSourceIcon source={entry.kind} className="h-3 w-3" />
              <span className="truncate">{entry.label}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">
                {entry.kind === 'watch'
                  ? t('activity:agentWatch.left', { remaining })
                  : t('activity:agentWatch.next', { remaining })}
              </span>
              {active ? (
                <ChevronUp className="h-3 w-3 shrink-0" />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0" />
              )}
            </button>
          );
        })}
      </div>
      {open ? (
        <div
          className="rounded-md border border-border/60 bg-muted/30 text-xs"
          data-testid="agent-watch-panel"
        >
          <div className="flex items-start justify-between gap-2 border-b border-border/40 px-2 py-1">
            <div className="min-w-0 text-muted-foreground">
              <div className="truncate font-mono text-[11px]">
                {open.kind === 'watch' ? open.command : open.label}
              </div>
              <div className="text-[11px]">
                {open.kind === 'watch'
                  ? open.filter
                    ? t('activity:agentWatch.filter', { filter: open.filter })
                    : t('activity:agentWatch.everyLine')
                  : open.everyS
                    ? t('activity:agentWatch.every', {
                        interval: formatAgentWatchRemaining(open.everyS * 1000, 0),
                        fires: open.fires ?? 0,
                      })
                    : t('activity:agentWatch.once')}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void stop(open)}
              className="flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-destructive hover:bg-destructive/10"
            >
              <Square className="h-3 w-3" />
              {t('activity:agentWatch.stop')}
            </button>
          </div>
          <div className="max-h-56 overflow-auto px-2 py-1.5">
            {openNotices.length === 0 ? (
              <div className="text-muted-foreground">{t('activity:agentWatch.noNotices')}</div>
            ) : (
              openNotices.map((n) => {
                const { lines, more } = agentWatchNoticeLines(n, 6);
                return (
                  <div key={`${n.ts}-${n.title}`} className="mb-1.5 last:mb-0">
                    <div className="text-foreground/90">
                      <span className="mr-1.5 tabular-nums text-muted-foreground">
                        {new Date(n.ts).toLocaleTimeString()}
                      </span>
                      {n.title}
                    </div>
                    {lines.length > 0 ? (
                      <pre className="whitespace-pre-wrap break-all font-mono text-[11px] leading-snug text-muted-foreground">
                        {lines.join('\n')}
                        {more > 0 ? `\n${t('activity:agentWatch.moreLines', { count: more })}` : ''}
                      </pre>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
