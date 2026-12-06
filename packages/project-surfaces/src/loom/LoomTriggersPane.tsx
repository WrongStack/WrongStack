import type { LoomResultView } from '@wrongstack/webui-protocol';
import { Play, Power, RefreshCw, Square } from 'lucide-react';
import { useEffect, useState } from 'react';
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
  const [token, setToken] = useState<string | null>(null);
  const reply = useLoomReply(token);
  const result =
    reply?.type === 'loom.result'
      ? (reply.payload as LoomResultView)
      : reply?.type === 'loom.error'
        ? { ok: false, message: (reply.payload as { message: string }).message }
        : null;

  useEffect(() => {
    requestLoom('loom.triggers.get');
    const timer = setInterval(() => requestLoom('loom.triggers.get'), 15_000);
    return () => clearInterval(timer);
  }, []);

  const serve = triggers?.serve;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="loom-triggers">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold text-base">{t('loom.triggers.title')}</h2>
        <button
          type="button"
          className="p-1 text-muted-foreground hover:text-foreground"
          aria-label={t('loom.triggers.refresh')}
          onClick={() => requestLoom('loom.triggers.get')}
        >
          <RefreshCw className="h-3.5 w-3.5" />
        </button>
      </header>
      <section className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 p-3 text-sm">
        <Power
          className={cn('h-4 w-4', serve?.running ? 'text-emerald-600' : 'text-muted-foreground')}
        />
        <span>
          {serve?.running
            ? t('loom.triggers.serveRunning', { pid: serve.pid ?? '?' })
            : t('loom.triggers.serveStopped')}
        </span>
        <span className="text-muted-foreground text-xs">{t('loom.triggers.serveHint')}</span>
        <div className="ml-auto">
          {serve?.running ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!available}
              onClick={() => setToken(requestLoom('loom.serve.stop'))}
            >
              <Square className="h-3.5 w-3.5" />
              {t('loom.triggers.stop')}
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={!available}
              onClick={() => setToken(requestLoom('loom.serve.start'))}
            >
              <Play className="h-3.5 w-3.5" />
              {t('loom.triggers.start')}
            </Button>
          )}
        </div>
      </section>
      {result ? (
        <p className={cn('text-xs', result.ok ? 'text-emerald-600' : 'text-red-600')}>
          {result.message}
        </p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {triggers && triggers.pipelines.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t('loom.triggers.none')}</p>
        ) : null}
        <table className="w-full text-left text-xs">
          <tbody>
            {(triggers?.pipelines ?? []).flatMap((p) =>
              p.triggers.map((trigger) => (
                <tr key={`${p.ref}#${trigger.index}`} className="border-border/40 border-b">
                  <td className="py-1.5 pr-2 font-medium">{p.ref}</td>
                  <td className="py-1.5 pr-2">
                    <span className="rounded bg-muted px-1.5 py-0.5">{trigger.kind}</span>
                  </td>
                  <td className="py-1.5 pr-2 font-mono">{trigger.summary}</td>
                  <td className="py-1.5 pr-2">
                    {trigger.armed
                      ? t('loom.triggers.armed')
                      : trigger.stale
                        ? t('loom.triggers.stale')
                        : t('loom.triggers.disarmed')}
                  </td>
                  <td className="py-1.5 pr-2 text-muted-foreground">
                    {trigger.next
                      ? t('loom.triggers.next', {
                          at: new Date(trigger.next).toLocaleString(displayLocale()),
                        })
                      : ''}
                  </td>
                  <td className="py-1.5 text-right">
                    <Button
                      size="sm"
                      variant="outline"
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
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
