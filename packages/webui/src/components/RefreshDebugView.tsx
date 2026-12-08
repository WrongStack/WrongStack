import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  History,
  RotateCw,
  Server,
} from 'lucide-react';
import { type ReactElement, useMemo, useState } from 'react';
import { PageMotif } from '@/components/PageMotif';
import { useAppTranslation } from '@/i18n';
import { useChatStore } from '@/stores/chat-store';
import { useSessionStore } from '@/stores/session-store';
import { useUIStore } from '@/stores/ui-store';

type ProbeResult = 'probeMarkersPresent' | 'probeMarkersMissing' | 'probeSessionMismatch';

/** Displays local state after a page load and records observations for this visit. */
export function RefreshDebugView() {
  const session = useSessionStore((s) => s.session);
  const { t } = useAppTranslation();
  const persistedSessionId = useSessionStore.getState().session?.id;
  const projectName = useSessionStore((s) => s.projectName);
  const cwd = useSessionStore((s) => s.cwd);
  const mode = useSessionStore((s) => s.mode);
  const contextMode = useSessionStore((s) => s.contextMode);
  const lastVisitedAt = useSessionStore((s) => s.lastVisitedAt);

  const messages = useChatStore((s) => s.messages);
  const queueLen = useChatStore((s) => s.queue.length);
  const boundSessionId = useChatStore((s) => s.boundSessionId);

  const currentView = useUIStore((s) => s.currentView);
  const dockSection = useUIStore((s) => s.dockSection);

  const [probeLog, setProbeLog] = useState<Array<{ ts: number; result: ProbeResult }>>([]);

  const localStorageSize = useMemo(() => {
    if (typeof window === 'undefined') return 0;
    let total = 0;
    for (const key of [
      'wrongstack-session',
      'wrongstack-chat',
      'wrongstack-ui',
      'wrongstack-config',
    ]) {
      const v = window.localStorage.getItem(key);
      if (typeof v === 'string') total += v.length;
    }
    return total;
  }, [messages.length]);

  const sessionRehydrated =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { __wrongstackSessionRehydrated?: boolean })
        .__wrongstackSessionRehydrated,
    );
  const chatRehydrated =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { __wrongstackChatRehydrated?: boolean }).__wrongstackChatRehydrated,
    );

  const bleed =
    boundSessionId !== null && persistedSessionId !== undefined
      ? boundSessionId !== persistedSessionId
      : false;
  const latestProbe = probeLog[0];

  function recordProbe(): void {
    let result: ProbeResult = 'probeMarkersMissing';
    if (bleed) result = 'probeSessionMismatch';
    else if (sessionRehydrated && chatRehydrated) result = 'probeMarkersPresent';
    const ts = Date.now();
    setProbeLog((prev) => [{ ts, result }, ...prev].slice(0, 20));
  }

  return (
    <div className="h-full min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain bg-[hsl(var(--surface-2)/0.45)] p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5 sm:space-y-6">
        <header className="ws-page-header rounded-xl border border-border/70">
          <PageMotif kind="system" />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <h1 className="flex min-w-0 items-center gap-2">
                <RotateCw className="h-6 w-6 shrink-0 text-primary sm:h-7 sm:w-7" />
                <span className="wrap-anywhere">{t('activity:refresh.heading')}</span>
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">{t('activity:refresh.subtitle')}</p>
            </div>
            <button
              type="button"
              onClick={recordProbe}
              className="inline-flex min-h-9 w-full shrink-0 items-center justify-center rounded-md bg-primary px-3 py-1 text-sm font-medium text-primary-foreground shadow-sm shadow-primary/15 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-11 sm:w-auto"
            >
              {t('activity:refresh.recordProbe')}
            </button>
          </div>
          <p
            role="status"
            className={latestProbe ? 'mt-3 wrap-anywhere text-sm text-foreground' : 'sr-only'}
          >
            {latestProbe && t(`activity:refresh.${latestProbe.result}`)}
          </p>
        </header>

        {/* ── Session pointer ─────────────────────────────────────── */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Activity className="w-5 h-5" />
            {t('activity:refresh.latestSession')}
          </h2>
          <CardRow
            label={t('activity:refresh.restoredLocal')}
            ok={sessionRehydrated}
            extra={
              persistedSessionId
                ? t('activity:refresh.sessionIdExtra', { id: persistedSessionId })
                : t('activity:refresh.noSessionYet')
            }
          />
          <CardRow
            label={t('activity:refresh.activePointer')}
            ok={Boolean(session?.id)}
            extra={session ? formatSession(session) : 'null'}
          />
          <CardRow
            label={t('activity:refresh.lastVisited')}
            ok={lastVisitedAt > 0}
            extra={
              lastVisitedAt > 0
                ? new Date(lastVisitedAt).toISOString()
                : t('activity:refresh.never')
            }
          />
        </section>

        {/* ── Persisted env ───────────────────────────────────────── */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Database className="w-5 h-5" />
            {t('activity:refresh.persistedEnv')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <DataTile label="projectName" value={projectName || '∅'} />
            <DataTile label="cwd" value={cwd || '∅'} mono />
            <DataTile label="mode" value={mode} mono />
            <DataTile label="contextMode" value={contextMode} mono />
          </div>
        </section>

        {/* ── Chat transcript ─────────────────────────────────────── */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <History className="w-5 h-5" />
            {t('activity:refresh.transcriptRehydrate')}
          </h2>
          <CardRow
            label={t('activity:refresh.localTranscript')}
            ok={chatRehydrated && (messages.length > 0 || boundSessionId === null)}
            extra={
              messages.length === 0
                ? t('activity:refresh.noMessages')
                : t('activity:refresh.messagesExtra', { count: messages.length, queued: queueLen })
            }
          />
          <CardRow
            label={t('activity:refresh.noBleed')}
            ok={!bleed}
            extra={
              bleed
                ? t('activity:refresh.bleedExtra', {
                    bound: boundSessionId ?? '∅',
                    active: persistedSessionId ?? '∅',
                  })
                : t('activity:refresh.transcriptBinds')
            }
            warn={bleed}
          />
          {messages.length > 0 && (
            <div className="space-y-1 rounded-lg border border-border/70 bg-card/65 p-3 wrap-anywhere font-mono text-xs">
              <div>
                <span className="text-muted-foreground">first:</span> {previewMessage(messages[0])}
              </div>
              <div>
                <span className="text-muted-foreground">last:</span>{' '}
                {previewMessage(messages[messages.length - 1] ?? messages[0])}
              </div>
            </div>
          )}
        </section>

        {/* ── Persisted UI state ──────────────────────────────────── */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <Server className="w-5 h-5" />
            {t('activity:refresh.uiWorkspace')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <DataTile label="currentView" value={currentView} mono />
            <DataTile
              label="dockSection"
              value={dockSection ?? t('activity:refresh.noneValue')}
              mono
            />
          </div>
          <p className="text-xs text-muted-foreground">
            {t('activity:refresh.payloadSize', { count: localStorageSize })}
          </p>
        </section>

        {/* ── Probe log ───────────────────────────────────────────── */}
        <section className="space-y-2">
          <h2 className="text-lg font-semibold">{t('activity:refresh.probeLog')}</h2>
          {probeLog.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('activity:refresh.noProbes')}</p>
          ) : (
            <ul className="space-y-1 text-xs font-mono">
              {probeLog.map((p, i) => (
                <li
                  key={`${p.ts}-${i}`}
                  className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-border/60 px-2 py-1.5"
                >
                  {p.result === 'probeMarkersPresent' ? (
                    <CheckCircle2 className="size-4 shrink-0 text-success" aria-hidden="true" />
                  ) : (
                    <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                  )}
                  <time dateTime={new Date(p.ts).toISOString()} className="text-muted-foreground">
                    {new Date(p.ts).toLocaleTimeString()}
                  </time>
                  <span className="min-w-0 wrap-anywhere">{t(`activity:refresh.${p.result}`)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function CardRow({
  label,
  extra,
  ok,
  warn,
}: {
  label: string;
  extra: string;
  ok: boolean;
  warn?: boolean;
}): ReactElement {
  const tone = warn
    ? 'border-warning/40 bg-warning/10 text-warning'
    : ok
      ? 'border-success/40 bg-success/10 text-success'
      : 'border-border bg-muted/40 text-muted-foreground';
  return (
    <div className={`rounded-lg border px-3 py-2 ${tone}`}>
      <div className="flex min-w-0 items-center gap-2 text-xs font-medium">
        {ok && !warn ? (
          <CheckCircle2 className="h-4 w-4 shrink-0" />
        ) : (
          <AlertTriangle className="h-4 w-4 shrink-0" />
        )}
        <span className="min-w-0 wrap-anywhere">{label}</span>
      </div>
      <div className="mt-1 wrap-anywhere font-mono text-xs">{extra}</div>
    </div>
  );
}

function DataTile({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}): ReactElement {
  return (
    <div className="min-w-0 rounded-lg border border-border/70 bg-card/75 p-3 shadow-sm">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={'mt-1 wrap-anywhere text-sm ' + (mono ? 'font-mono' : 'font-medium')}>
        {value}
      </p>
    </div>
  );
}

function formatSession(s: {
  id: string;
  title?: string | undefined;
  model: string;
  provider: string;
}): string {
  const title = s.title?.trim();
  return title
    ? `${s.id} — "${title}" (${s.provider}/${s.model})`
    : `${s.id} (${s.provider}/${s.model})`;
}

function previewMessage(m: { role: string; content: string }): string {
  const c = (m.content ?? '').trim().replace(/\s+/g, ' ');
  return `[${m.role}] ${c.length > 100 ? `${c.slice(0, 99)}…` : c}`;
}
