'use client';

import {
  type AgentWatchEntry,
  type AgentWatchNotice,
  agentWatchesForSession,
  agentWatchNoticeLines,
  formatAgentWatchRemaining,
} from '@wrongstack/webui-protocol';
import { AlarmClock, ChevronDown, ChevronRight, Eye, Square, Terminal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ChatEntry } from '../lib/session';
import './agent-watches.css';

const TICK_MS = 1000;
const PANEL_NOTICES = 8;
const PREVIEW_LINES = 3;

const SOURCE_NAME: Record<AgentWatchNotice['source'], string> = {
  watch: 'watch',
  timer: 'timer',
  process: 'process',
  host: 'host',
};

function SourceIcon({ source }: { source: AgentWatchNotice['source'] }) {
  const Icon = source === 'timer' ? AlarmClock : source === 'process' ? Terminal : Eye;
  return <Icon size={13} aria-hidden />;
}

const keyOf = (entry: Pick<AgentWatchEntry, 'kind' | 'id'>) => `${entry.kind}:${entry.id}`;

/**
 * What this session's agent is waiting to be told about, above the composer: one chip per
 * `process_watch` and `session_wakeup` timer with the time left. A chip opens the notices it
 * raised and a Stop button; stopping is the user's, and the agent is told without a new turn.
 * Fed by `agent_watch.snapshot`, asked for once the session is ready; the countdown runs here.
 */
export function AgentWatchStrip({
  sessionId,
  entries: allEntries,
  messages,
  ready,
  send,
}: {
  sessionId: string;
  entries: readonly AgentWatchEntry[];
  messages: readonly ChatEntry[];
  ready: boolean;
  send: (type: string, payload?: Record<string, unknown>) => boolean;
}) {
  const entries = useMemo(
    () => agentWatchesForSession(allEntries, sessionId),
    [allEntries, sessionId],
  );
  const [openKey, setOpenKey] = useState<string | undefined>();
  const [armed, setArmed] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (ready && sessionId) send('agent_watch.list', { sessionId });
  }, [ready, sessionId, send]);
  useEffect(() => {
    if (entries.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [entries.length]);
  if (entries.length === 0) return null;
  const open = entries.find((entry) => keyOf(entry) === openKey);
  const notices = open
    ? messages
        .flatMap((message) => (message.watchNotice ? [message.watchNotice] : []))
        .filter((notice) => notice.handle === open.id && notice.source === open.kind)
        .slice(-PANEL_NOTICES)
    : [];
  return (
    <section className="agent-watches" aria-label="Agent watches">
      <div className="agent-watch-chips">
        <span className="agent-watch-label">Watching</span>
        {entries.map((entry) => {
          const key = keyOf(entry);
          const active = key === openKey;
          const remaining = formatAgentWatchRemaining(entry.until, now);
          return (
            <button
              key={key}
              type="button"
              className={active ? 'agent-watch-chip active' : 'agent-watch-chip'}
              aria-expanded={active}
              aria-label={
                entry.kind === 'watch'
                  ? `Watch: ${entry.label}, ${remaining} left`
                  : `Timer: ${entry.label}, next in ${remaining}`
              }
              title={entry.kind === 'watch' ? (entry.command ?? entry.label) : entry.label}
              onClick={() => setOpenKey(active ? undefined : key)}
            >
              <SourceIcon source={entry.kind} />
              <span className="agent-watch-chip-label">{entry.label}</span>
              <span className="agent-watch-chip-time">
                {entry.kind === 'watch' ? `${remaining} left` : `in ${remaining}`}
              </span>
            </button>
          );
        })}
      </div>
      {open && (
        <div className="agent-watch-panel">
          <div className="agent-watch-panel-head">
            <div>
              <code>{open.kind === 'watch' ? open.command : open.label}</code>
              <small>
                {open.kind === 'watch'
                  ? open.filter
                    ? `Lines matching ${open.filter}`
                    : 'Every output line'
                  : open.everyS
                    ? `Every ${formatAgentWatchRemaining(open.everyS * 1000, 0)} · fired ${open.fires ?? 0}×`
                    : 'Fires once'}
              </small>
            </div>
            {/* Stopping ends the watch's command: a second click confirms it. */}
            <button
              type="button"
              className="agent-watch-stop"
              onClick={() => {
                if (armed !== keyOf(open)) {
                  setArmed(keyOf(open));
                  return;
                }
                setArmed(undefined);
                send('agent_watch.stop', { sessionId, kind: open.kind, id: open.id });
              }}
            >
              <Square size={12} aria-hidden /> {armed === keyOf(open) ? 'Stop now?' : 'Stop'}
            </button>
          </div>
          {notices.length === 0 ? (
            <p className="agent-watch-empty">No notices yet</p>
          ) : (
            <ul>
              {notices.map((notice) => {
                const { lines, more } = agentWatchNoticeLines(notice, 6);
                return (
                  <li key={`${notice.ts}-${notice.title}`}>
                    <span>{notice.title}</span>
                    {lines.length > 0 && (
                      <pre>
                        {lines.join('\n')}
                        {more > 0 ? `\n… ${more} more lines` : ''}
                      </pre>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** One notice the agent received, as a compact transcript row; long output folds. */
export function AgentWatchNoticeRow({ notice }: { notice: AgentWatchNotice }) {
  const [open, setOpen] = useState(false);
  const { lines, more } = agentWatchNoticeLines(
    notice,
    open ? Number.MAX_SAFE_INTEGER : PREVIEW_LINES,
  );
  return (
    <div className="agent-watch-notice" data-source={notice.source}>
      <div className="agent-watch-notice-head">
        <SourceIcon source={notice.source} />
        <span className="agent-watch-notice-source">
          {SOURCE_NAME[notice.source]} {notice.handle}
        </span>
        <span className="agent-watch-notice-title">{notice.title}</span>
        <time dateTime={new Date(notice.ts).toISOString()}>
          {new Date(notice.ts).toLocaleTimeString()}
        </time>
      </div>
      {lines.length > 0 && <pre>{lines.join('\n')}</pre>}
      {lines.length > 0 && (more > 0 || open) && (
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
          {open ? 'Show less' : `Show ${more} more lines`}
        </button>
      )}
    </div>
  );
}
