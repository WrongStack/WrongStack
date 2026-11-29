import { type CSSProperties, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useDesktopText } from './desktop-i18n';
import { displayCount } from './display-dates';
import type { EngineState } from './engine-state';
import { surfaceI18n } from './surface-i18n';
import { conversationToolCallCounts } from './tool-stats-model';
import { AGENT_OWN_TOOL } from './tool-view';
import { Badge } from './ui';

/** Failed and running calls per tool, from the loaded activity (optional). */
export interface ToolOutcomes {
  failed: ReadonlyMap<string, number>;
  running: ReadonlyMap<string, number>;
}

/** A local, live conversation summary; never fetches counts from another session. */
export function SessionToolSummary({
  activity,
  outcomes,
}: {
  activity: Pick<EngineState, 'toolCalls'>;
  outcomes?: ToolOutcomes;
}) {
  const { t } = useDesktopText();
  const { t: words } = useTranslation('sessionInspector', { i18n: surfaceI18n });
  const summary = useMemo(() => conversationToolCallCounts(activity), [activity.toolCalls]);
  // Each tool's bar is its share of the busiest tool, so the leader always fills the row.
  const busiest = Math.max(1, ...summary.tools.map((tool) => tool.calls));
  return (
    <section className="session-tool-summary" aria-label={t('toolStats.title')}>
      <h3>{t('toolStats.title')}</h3>
      <p>{t('toolStats.thisConversation')}</p>
      <dl>
        <div className="session-tool-total">
          <dt>{words('total')}</dt>
          <dd>{displayCount(summary.total)}</dd>
        </div>
        {summary.tools.map((tool) => {
          const own = tool.name === AGENT_OWN_TOOL;
          const failed = outcomes?.failed.get(tool.name) ?? 0;
          const running = outcomes?.running.get(tool.name) ?? 0;
          return (
            <div
              key={tool.name}
              className="session-tool-row"
              style={{ '--share': `${(tool.calls / busiest) * 100}%` } as CSSProperties}
            >
              <dt title={own ? words('agentOwnToolHint') : undefined}>
                {own ? <span>{words('agentOwnTool')}</span> : <code>{tool.name}</code>}
                {failed > 0 && (
                  <Badge tone="danger">{words('failedCount', { count: failed })}</Badge>
                )}
                {running > 0 && (
                  <Badge tone="accent">{words('runningCount', { count: running })}</Badge>
                )}
              </dt>
              <dd>{displayCount(tool.calls)}</dd>
            </div>
          );
        })}
      </dl>
      {!summary.total && <p>{t('toolStats.none')}</p>}
    </section>
  );
}
