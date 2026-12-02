import { useEffect, useState } from 'react';
import { ConversationReconnect } from './ConversationReconnect';
import { useDesktopText } from './desktop-i18n';
import { displayDateTime, displayTime } from './display-dates';
import { journalReader } from './engine-stream';
import { isLive, type Session, sessionStatus } from './model';
import { request } from './platform';
import {
  type DraftDiagnostics,
  recoveryDraft,
  recoveryIdentity,
  recoveryLayout,
} from './recovery-identity';
import { canReconnect, type JournalStatus, journalStatus } from './session-reconnect-model';
import { useNow, windowVisible } from './use-now';
import './reconnect.css';

/**
 * The desktop's counterpart of the WebUI's refresh diagnostics: what carries over when the
 * window reloads or the app restarts. For each of the project's conversations it shows the
 * engine's state, how far this window has read its journal and which session it recorded,
 * with a reconnect for conversations whose engine stopped.
 */
export function ConnectionDiagnostics({
  sessions,
  layout,
  draftDiagnostics,
}: {
  sessions: readonly Session[];
  layout?: string | null | undefined;
  draftDiagnostics?: ((id: string) => DraftDiagnostics) | undefined;
}) {
  const { t } = useDesktopText();
  // Journal readers advance on their own; the shared clock re-reads the table once a second.
  useNow(1000);
  const [identities, setIdentities] = useState<Record<string, string>>({});
  const [draftVersions, setDraftVersions] = useState<Record<string, Record<string, unknown>>>({});
  const liveIds = sessions
    .filter((session) => session.kind === 'agent' && isLive(session))
    .map((session) => session.id)
    .sort()
    .join('\n');
  useEffect(() => {
    let cancelled = false,
      busy = false,
      refreshPending = false;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const savedDrafts: Record<string, Record<string, unknown>> = {};
        const pairs = await Promise.all(
          liveIds
            .split('\n')
            .filter(Boolean)
            .map(async (id) => {
              try {
                const [value, versions] = await Promise.all([
                  request<Record<string, unknown>>('engine.identity', { id }).catch(() => null),
                  request<Record<string, unknown>>('draft.revisions', { id }).catch(
                    () => undefined,
                  ),
                ]);
                if (versions) savedDrafts[id] = versions;
                return [
                  id,
                  typeof value?.['sessionId'] === 'string' ? value['sessionId'] : '',
                ] as const;
              } catch {
                return [id, ''] as const;
              }
            }),
        );
        if (!cancelled) {
          setIdentities(Object.fromEntries(pairs));
          setDraftVersions(savedDrafts);
        }
      } finally {
        busy = false;
        if (refreshPending) {
          refreshPending = false;
          if (!cancelled && windowVisible()) void poll();
        }
      }
    };
    const pollWhenVisible = () => {
      if (windowVisible()) void poll();
    };
    const onVisibilityChange = () => {
      if (!windowVisible()) return;
      // Coalesce visibility refreshes without queuing a retry on each interval tick.
      if (busy) refreshPending = true;
      else void poll();
    };
    void poll();
    const timer = setInterval(pollWhenVisible, 5000);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [liveIds]);
  const savedLayout = recoveryLayout(layout);
  const agents = sessions.filter((session) => session.kind === 'agent');
  const journalText = (status: JournalStatus) =>
    status.kind === 'reading'
      ? t('connectionView.journal.reading', { percent: status.percent })
      : t(`connectionView.journal.${status.kind}`);
  return (
    <section className="connection-diagnostics" aria-label={t('connectionView.title')}>
      <header>
        <span className="eyebrow">{t('connectionView.eyebrow')}</span>
        <h2>{t('connectionView.title')}</h2>
        <p>{t('connectionView.body')}</p>
        <p className="field-help">
          {t('connectionView.summary', {
            live: agents.filter(isLive).length,
            attention: agents.filter(canReconnect).length,
          })}
        </p>
      </header>
      {savedLayout && (
        <p className="field-help">
          {t('recoveryIdentity.layout')} · {savedLayout.project || '—'} ·{' '}
          {savedLayout.selected || '—'} · {savedLayout.page || '—'}
        </p>
      )}
      {agents.length === 0 ? (
        <p className="field-help">{t('connectionView.none')}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">{t('connectionView.column.conversation')}</th>
              <th scope="col">{t('connectionView.column.engine')}</th>
              <th scope="col">{t('connectionView.column.journal')}</th>
              <th scope="col">{t('connectionView.column.updated')}</th>
              <th scope="col">
                <span className="sr-only">{t('connectionView.column.action')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {agents.map((session) => {
              const progress = journalReader('engine', session.id);
              // "Identity comparison pending" on every row was a check not yet run, not a finding.
              const identity = recoveryIdentity(
                identities[session.id],
                progress?.sessionId,
                progress?.hydrating ?? true,
              );
              const draft = recoveryDraft(
                draftDiagnostics?.(session.id),
                draftVersions[session.id],
              );
              return (
                <tr key={session.id}>
                  <td>
                    <strong>{session.title}</strong>
                    {progress?.sessionId && (
                      <small>{t('connectionView.recorded', { id: progress.sessionId })}</small>
                    )}
                    {identity !== 'pending' && (
                      <small role="status">{t(`recoveryIdentity.${identity}`)}</small>
                    )}
                    {identities[session.id] && (
                      <small>
                        {t('recoveryIdentity.expected', { id: identities[session.id] })}
                      </small>
                    )}
                    {draft !== 'pending' && <small>{t(`recoveryDraft.${draft}`)}</small>}
                    {progress && (
                      // The WebUI's transcript check after F5: what this window rebuilt.
                      <small>{t('connectionView.restored', { count: progress.messages })}</small>
                    )}
                  </td>
                  <td>
                    {/* The sidebar's words for the same state ("Paused", not "interrupted"). */}
                    {t(`fleetView.status.${sessionStatus(session)}`)}
                    {session.error && <small>{session.error}</small>}
                  </td>
                  <td>
                    {journalText(journalStatus(progress))}
                    {progress?.lastAt ? (
                      <small>
                        {t('connectionView.lastFrame', {
                          time: displayTime(progress.lastAt),
                        })}
                      </small>
                    ) : null}
                  </td>
                  <td>{displayDateTime(session.updatedAt)}</td>
                  <td>
                    <ConversationReconnect session={session} compact />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
