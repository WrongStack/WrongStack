import {
  type AgentWatchEntry,
  type AgentWatchNotice,
  agentWatchesForSession,
  agentWatchNoticeLines,
  formatAgentWatchRemaining,
  parseAgentWatchSnapshot,
} from '@wrongstack/webui-protocol';
import { AlarmClock, ChevronDown, ChevronRight, Eye, Square, Terminal } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';
import type { EngineState } from './engine-state';
import './agent-watches.css';

const TICK_MS = 1000;
const PANEL_NOTICES = 8;
const PREVIEW_LINES = 3;

function SourceIcon({ source }: { source: AgentWatchNotice['source'] }) {
  const Icon = source === 'timer' ? AlarmClock : source === 'process' ? Terminal : Eye;
  return <Icon size={13} aria-hidden />;
}

const keyOf = (entry: Pick<AgentWatchEntry, 'kind' | 'id'>) => `${entry.kind}:${entry.id}`;

/**
 * What this conversation's agent is waiting to be told about: one chip per `process_watch`
 * (a command whose output lines become notices) and `session_wakeup` timer, with the time
 * left. A chip opens the notices it raised and a Stop button; stopping is the user's, and the
 * agent is told without starting a turn. Fed by `agent_watch.snapshot`, which the engine sends
 * when the set changes; the countdown runs here.
 */
export function AgentWatches({
  state,
  command,
}: {
  state: EngineState;
  command?: EngineCommand | undefined;
}) {
  const { t } = useDesktopText();
  const entries = useMemo(
    () =>
      agentWatchesForSession(
        parseAgentWatchSnapshot(state.results['agent_watch.snapshot']),
        state.sessionId,
      ),
    [state.results, state.sessionId],
  );
  const [openKey, setOpenKey] = useState<string | undefined>();
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState('');
  const [stopping, setStopping] = useState<string | undefined>();
  useEffect(() => {
    if (entries.length === 0) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [entries.length]);
  if (entries.length === 0) return null;
  const open = entries.find((entry) => keyOf(entry) === openKey);
  const notices = open
    ? state.messages
        .flatMap((message) => message.noticesAfter ?? [])
        .filter((notice) => notice.handle === open.id && notice.source === open.kind)
        .slice(-PANEL_NOTICES)
    : [];
  const stop = async (entry: AgentWatchEntry) => {
    if (!command || stopping) return;
    setStopping(keyOf(entry));
    setError('');
    try {
      await command(
        'agent_watch.stop',
        { sessionId: state.sessionId, kind: entry.kind, id: entry.id },
        ['key.operation_result'],
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setStopping(undefined);
    }
  };
  return (
    <section className="agent-watches" aria-label={t('agentWatch.stripLabel')}>
      <div className="agent-watch-chips">
        <span className="agent-watch-label">{t('agentWatch.stripLabel')}</span>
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
              aria-label={t(`agentWatch.chip.${entry.kind}`, { label: entry.label, remaining })}
              title={entry.kind === 'watch' ? (entry.command ?? entry.label) : entry.label}
              onClick={() => setOpenKey(active ? undefined : key)}
            >
              <SourceIcon source={entry.kind} />
              <span className="agent-watch-chip-label">{entry.label}</span>
              <span className="agent-watch-chip-time">
                {t(entry.kind === 'watch' ? 'agentWatch.left' : 'agentWatch.next', { remaining })}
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
                    ? t('agentWatch.filter', { filter: open.filter })
                    : t('agentWatch.everyLine')
                  : open.everyS
                    ? t('agentWatch.every', {
                        interval: formatAgentWatchRemaining(open.everyS * 1000, 0),
                        fires: open.fires ?? 0,
                      })
                    : t('agentWatch.once')}
              </small>
            </div>
            {command && (
              <button
                type="button"
                className="agent-watch-stop"
                disabled={stopping !== undefined}
                onClick={() => void stop(open)}
              >
                <Square size={12} aria-hidden /> {t('agentWatch.stop')}
              </button>
            )}
          </div>
          {error && <p className="agent-watch-error">{error}</p>}
          {notices.length === 0 ? (
            <p className="agent-watch-empty">{t('agentWatch.noNotices')}</p>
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
                        {more > 0 ? `\n${t('agentWatch.moreLines', { count: more })}` : ''}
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

/** One notice the agent received, as a compact row in the transcript; long output folds. */
export function AgentWatchNoticeRow({ notice }: { notice: AgentWatchNotice }) {
  const { t } = useDesktopText();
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
          {t(`agentWatch.source.${notice.source}`, { id: notice.handle })}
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
          {open ? t('agentWatch.showLess') : t('agentWatch.showMore', { count: more })}
        </button>
      )}
    </div>
  );
}
