import type { LoomGraph } from '@wrongstack/webui-protocol';
import { useAppTranslation } from '../lib/i18n';

/** Full ordered guards; the journal only counts source/target pairs, not individual guards. */
export function LoomStepRoutes({
  graph,
  id,
  edgesTaken,
}: {
  graph: LoomGraph;
  id: string;
  edgesTaken?: Record<string, number> | undefined;
}) {
  const { t } = useAppTranslation('activity');
  const routes = graph.edges.flatMap((edge, index) => (edge.from === id ? [{ edge, index }] : []));
  return (
    <section className="space-y-1 text-xs" data-testid="loom-step-routes">
      <h3 className="font-semibold">{t('loom.editor.routes')}</h3>
      {routes.length ? (
        <ol className="divide-y divide-border border-y border-border">
          {routes.map(({ edge, index }) => (
            <li key={index} className="grid gap-1 py-1.5">
              <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <span aria-hidden="true">↓</span>
                <code className="min-w-0 wrap-anywhere">{edge.to}</code>
                {edge.loopMax !== undefined ? (
                  <span className="text-muted-foreground">
                    {t('loom.editor.loop')} ≤ {edge.loopMax}
                  </span>
                ) : null}
              </div>
              <code className="wrap-anywhere whitespace-pre-wrap text-muted-foreground">
                {edge.when || t('loom.editor.always')}
              </code>
            </li>
          ))}
        </ol>
      ) : (
        <p className="text-muted-foreground">
          {t('loom.graph.noRoutes', { defaultValue: 'No explicit outgoing routes.' })}
        </p>
      )}
      {edgesTaken
        ? [...new Set(routes.map(({ edge }) => edge.to))].map((to) => {
            const count = edgesTaken[`${id}->${to}`] ?? 0;
            return count > 0 ? (
              <p key={to} className="wrap-anywhere text-primary">
                {t('loom.graph.routeTaken', {
                  defaultValue: 'Taken → {{target}} (×{{count}})',
                  target: to,
                  count,
                })}
              </p>
            ) : null;
          })
        : null}
    </section>
  );
}
