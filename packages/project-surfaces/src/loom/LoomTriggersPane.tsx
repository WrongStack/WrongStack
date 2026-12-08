import type { LoomResultView } from '@wrongstack/webui-protocol';
import { Play, Power, RefreshCw, Square } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { requestLoom, useLoomReply, useLoomStore } from './loom-store';

/**
 * Queues and schedules: every pipeline trigger, whether it is armed, when an
 * armed cron trigger fires next, and the `wstack loom serve` that fires them.
 */
export function LoomTriggersPane({ available }: { available: boolean }) {
  const { t } = useAppTranslation('activity');
  const triggers = useLoomStore((s) => s.triggers);
  const [readToken, setReadToken] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const readReply = useLoomReply(readToken);
  const readError =
    readReply?.type === 'loom.error' ? (readReply.payload as { message: string }).message : null;
  const reply = useLoomReply(token);
  const result =
    reply?.type === 'loom.result'
      ? (reply.payload as LoomResultView)
      : reply?.type === 'loom.error'
        ? { ok: false, message: (reply.payload as { message: string }).message }
        : null;

  const refresh = useCallback(() => setReadToken(requestLoom('loom.triggers.get')), []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  const serve = triggers?.serve;
  return (
    <div
      className="@container flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain"
      data-testid="loom-triggers"
    >
      <header className="flex shrink-0 items-center gap-2">
        <h2 className="min-w-0 flex-1 wrap-anywhere text-base font-semibold">
          {t('loom.triggers.title')}
        </h2>
        <button
          type="button"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-11"
          aria-label={t('loom.triggers.refresh')}
          onClick={refresh}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </header>
      {result ? (
        <p
          role={result.ok ? 'status' : 'alert'}
          className={cn('wrap-anywhere text-xs', result.ok ? 'text-success' : 'text-destructive')}
        >
          {result.message}
        </p>
      ) : null}
      {readError !== null ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 wrap-anywhere text-sm text-destructive"
        >
          {readError}
        </p>
      ) : !serve ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('common:action.loading')}
        </p>
      ) : (
        <>
          <section className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg border border-border/60 p-3 wrap-anywhere text-sm">
            <Power
              className={cn(
                'size-4 shrink-0',
                serve.running ? 'text-success' : 'text-muted-foreground',
              )}
            />
            <span>
              {serve.running
                ? t('loom.triggers.serveRunning', { pid: serve.pid ?? '?' })
                : t('loom.triggers.serveStopped')}
            </span>
            <span className="text-muted-foreground text-xs">{t('loom.triggers.serveHint')}</span>
            <div className="ml-auto">
              {serve.running ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="pointer-coarse:min-h-11"
                  disabled={!available}
                  onClick={() => setToken(requestLoom('loom.serve.stop'))}
                >
                  <Square className="h-3.5 w-3.5" />
                  {t('loom.triggers.stop')}
                </Button>
              ) : (
                <Button
                  size="sm"
                  className="pointer-coarse:min-h-11"
                  disabled={!available}
                  onClick={() => setToken(requestLoom('loom.serve.start'))}
                >
                  <Play className="h-3.5 w-3.5" />
                  {t('loom.triggers.start')}
                </Button>
              )}
            </div>
          </section>
          {triggers?.pipelines.every((pipeline) => pipeline.triggers.length === 0) ? (
            <p role="status" className="text-sm text-muted-foreground">
              {t('loom.triggers.none')}
            </p>
          ) : (
            <ul className="space-y-2 text-xs">
              {(triggers?.pipelines ?? []).flatMap((p) =>
                p.triggers.map((trigger) => (
                  <li
                    key={`${p.ref}#${trigger.index}`}
                    className="flex min-w-0 flex-wrap items-center gap-2 rounded-lg border border-border/60 px-3 py-2 wrap-anywhere @3xl:grid @3xl:grid-cols-[minmax(0,1.3fr)_5rem_minmax(0,1.5fr)_minmax(0,0.8fr)_minmax(0,1fr)_6rem]"
                  >
                    <span className="min-w-0 basis-full font-medium">{p.ref}</span>
                    <span className="w-fit max-w-full rounded bg-muted px-1.5 py-0.5">
                      {trigger.kind}
                    </span>
                    <span className="min-w-0 basis-full font-mono">{trigger.summary}</span>
                    <span>
                      {trigger.armed
                        ? t('loom.triggers.armed')
                        : trigger.stale
                          ? t('loom.triggers.stale')
                          : t('loom.triggers.disarmed')}
                    </span>
                    <span className="min-w-0 text-muted-foreground">
                      {trigger.next
                        ? t('loom.triggers.next', {
                            at: new Date(trigger.next).toLocaleString(displayLocale()),
                          })
                        : ''}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="ml-auto pointer-coarse:min-h-11"
                      disabled={!available}
                      onClick={() =>
                        setToken(
                          requestLoom(trigger.armed ? 'loom.trigger.disarm' : 'loom.trigger.arm', {
                            ref: p.ref,
                            trigger: trigger.index,
                          }),
                        )
                      }
                    >
                      {trigger.armed ? t('loom.triggers.disarm') : t('loom.triggers.arm')}
                    </Button>
                  </li>
                )),
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
