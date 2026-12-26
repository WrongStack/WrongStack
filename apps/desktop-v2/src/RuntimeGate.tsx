import { LoaderCircle, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { HostPollFailures, isHostTimeout } from './host-poll';
import { request } from './platform';

type RuntimeGateProps = {
  scope: 'project' | 'profile';
  projectId?: string;
  children: React.ReactNode;
  loadingTitle?: string;
  background?: boolean;
};

export function RuntimeGate(props: RuntimeGateProps) {
  // Readiness belongs to one runtime and must reset before the new page can commit.
  return <RuntimeGateState key={JSON.stringify([props.scope, props.projectId])} {...props} />;
}

function RuntimeGateState({
  scope,
  projectId,
  children,
  loadingTitle,
  background,
}: RuntimeGateProps) {
  const { t } = useDesktopText();
  const [status, setStatus] = useState('starting');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const params = scope === 'project' ? { projectId } : {};
    setStatus('starting');
    setError('');
    const failures = new HostPollFailures();
    let delay = 1000;
    function failed(error: unknown) {
      if (stopped) return;
      if (isHostTimeout(error)) {
        // A lost open response does not imply the open failed. Probe status first.
        failures.shouldReport(error);
        timer = setTimeout(poll, delay);
        delay = Math.min(8000, delay * 2);
        return;
      }
      failures.recovered();
      setError(error instanceof Error ? error.message : String(error));
      setStatus('error');
    }
    async function poll() {
      try {
        const result = await request<{ status: string; error: string | null }>(
          `${scope}.status`,
          params,
        );
        if (stopped) return;
        // Services the host stopped for being idle read as never started: start them again.
        if (result.status === 'idle') {
          setStatus('starting');
          await request(`${scope}.open`, params);
          if (stopped) return;
          timer = setTimeout(poll, 250);
        }
        failures.recovered();
        delay = 1000;
        if (result.status === 'idle') return;
        setStatus(result.status);
        setError(result.error ?? '');
        // A starting engine is checked often: the page appears as soon as it is ready instead
        // of up to a second later. A stopping one is followed until it is gone. A running one is
        // only watched for a stop.
        if (result.status === 'starting' || result.status === 'stopping')
          timer = setTimeout(poll, 250);
        else if (result.status === 'running') timer = setTimeout(poll, 1000);
      } catch (error) {
        failed(error);
      }
    }
    void request(`${scope}.open`, { ...params, retry: retry > 0 })
      .then(() => {
        if (!stopped) void poll();
      })
      .catch(failed);
    return () => {
      stopped = true;
      failures.recovered();
      clearTimeout(timer);
    };
  }, [scope, projectId, retry]);
  if (background && status !== 'running') return null;
  if (status === 'error' || status === 'stopped')
    return (
      <section className="runtime-state">
        <h2>{t('gate.failed')}</h2>
        <p role="alert">{error || t('gate.stopped')}</p>
        <button
          type="button"
          className="button secondary"
          onClick={() => setRetry((retry) => retry + 1)}
        >
          <RefreshCw size={15} />
          {t('gate.retry')}
        </button>
      </section>
    );
  if (status !== 'running')
    return (
      <section className="runtime-state">
        <LoaderCircle className="spin" size={25} />
        <h2>{loadingTitle ?? t(scope === 'project' ? 'gate.project' : 'gate.settings')}</h2>
        <p>{t('gate.moment')}</p>
      </section>
    );
  return children;
}
