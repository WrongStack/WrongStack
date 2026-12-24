import { RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { projectHttp } from './engine-http';

interface ProjectSyncStatus {
  bound: boolean;
  autoStart: boolean;
  intervalMinutes?: number | undefined;
  repository?: string | undefined;
  channelId?: string | undefined;
  replicaId?: string | undefined;
  accountId?: number | undefined;
  runner?: { running: boolean; pid?: number; startedAt?: string } | undefined;
}

/**
 * ADR-61e8d248: private repository connection, signed device identity,
 * scheduling and synchronization status. No secret fields — keys stay in the
 * vault, and enrolling additional devices stays a vault-side flow documented
 * in docs/project-state.md. The scheduling toggle is the explicit approval
 * the ADR requires before anything runs at startup.
 */
export function ProjectSyncSettings({ projectId }: { projectId: string }) {
  const { t } = useDesktopText();
  const [status, setStatus] = useState<ProjectSyncStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // A late reply from a project the operator already left must not land on the new one.
  const current = useRef('');
  current.current = projectId;

  const http = useMemo(() => projectHttp(projectId), [projectId]);

  const read = useCallback(() => {
    setError('');
    void http('/api/project-sync/status')
      .then((next) => {
        if (current.current === projectId) setStatus(next as ProjectSyncStatus);
      })
      .catch((cause: unknown) => {
        if (current.current === projectId)
          setError(cause instanceof Error ? cause.message : String(cause));
      });
  }, [http, projectId]);

  useEffect(() => {
    if (!projectId) return;
    read();
  }, [projectId, read]);

  const setSchedule = (autoStart: boolean) => {
    if (busy || !status?.bound) return;
    setBusy(true);
    setError('');
    void http('/api/project-sync/schedule', 'POST', {
      autoStart,
      ...(status.intervalMinutes ? { intervalMinutes: status.intervalMinutes } : {}),
    })
      .then((next) => {
        if (current.current === projectId) setStatus(next as ProjectSyncStatus);
      })
      .catch((cause: unknown) => {
        if (current.current === projectId)
          setError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (current.current === projectId) setBusy(false);
      });
  };

  return (
    <section
      className="project-sync-settings"
      aria-label={t('projectSync.title', { defaultValue: 'Project Sync' })}
    >
      <header>
        <RefreshCw size={16} aria-hidden="true" />
        <h3>{t('projectSync.title', { defaultValue: 'Project Sync' })}</h3>
      </header>
      {!status ? null : !status.bound ? (
        <p className="quiet-state">
          {t('projectSync.unbound', {
            defaultValue:
              'No private repository binding is configured for this checkout. Enroll through the trusted binding file outside the repository (docs/project-state.md); keys stay in the vault and are never entered here.',
          })}
        </p>
      ) : (
        <>
          <dl className="project-sync-facts">
            <div>
              <dt>{t('projectSync.repository', { defaultValue: 'Private repository' })}</dt>
              <dd>{status.repository ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('projectSync.device', { defaultValue: 'This device' })}</dt>
              <dd>{status.replicaId ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('projectSync.account', { defaultValue: 'Account' })}</dt>
              <dd>{status.accountId ?? '—'}</dd>
            </div>
            <div>
              <dt>{t('projectSync.interval', { defaultValue: 'Interval' })}</dt>
              <dd>
                {status.intervalMinutes
                  ? t('projectSync.intervalValue', {
                      defaultValue: '{{minutes}} minutes',
                      minutes: status.intervalMinutes,
                    })
                  : t('projectSync.manual', { defaultValue: 'Manual only' })}
              </dd>
            </div>
            <div>
              <dt>{t('projectSync.state', { defaultValue: 'Runner' })}</dt>
              <dd>
                {status.runner?.running
                  ? t('projectSync.running', {
                      defaultValue: 'Running (pid {{pid}})',
                      pid: status.runner.pid ?? '?',
                    })
                  : t('projectSync.stopped', { defaultValue: 'Stopped' })}
              </dd>
            </div>
          </dl>
          <button type="button" disabled={busy} onClick={() => setSchedule(!status.autoStart)}>
            {status.autoStart
              ? t('projectSync.disable', { defaultValue: 'Disable startup sync' })
              : t('projectSync.enable', { defaultValue: 'Sync on startup' })}
          </button>
        </>
      )}
      {error ? (
        <p role="alert" className="quiet-state">
          {error}
        </p>
      ) : null}
    </section>
  );
}
