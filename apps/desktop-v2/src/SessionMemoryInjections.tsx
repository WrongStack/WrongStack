import { Brain, ChevronRight, Sparkles } from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import { displayDecimal } from './display-dates';
import type { MemoryContext, MemoryInjectorRun } from './memory-injections';
import { recoveryDate } from './session-recovery-model';

/**
 * What SAGE put into this conversation's model context, as the engine reported it: the
 * memories the latest request carried, and each injector decision with what it rejected and why.
 * Only runs present in this conversation's engine event log are listed.
 */
export function SessionMemoryInjections({
  runs,
  context,
}: {
  runs: MemoryInjectorRun[];
  context: MemoryContext | null;
}) {
  const { t } = useDesktopText();
  const memories = (count: number) =>
    count === 1
      ? t('memoryInjections.oneMemory')
      : t('memoryInjections.memories', { number: count });
  const activeCount = context?.active.length ?? 0;
  return (
    <section className="memory-injections" aria-label={t('memoryInjections.label')}>
      <header className="memory-injections-header">
        <span className="memory-injections-icon" aria-hidden="true">
          <Brain size={15} />
        </span>
        <div className="memory-injections-heading">
          <strong>{t('memoryInjections.label')}</strong>
          <p className="settings-defaults-note">
            {context
              ? t(
                  context.active.length === 1
                    ? 'memoryInjections.carriedOne'
                    : 'memoryInjections.carriedMany',
                  {
                    number: context.active.length,
                    entered: context.entered.length,
                    left: context.exited.length,
                    at: recoveryDate(context.at),
                  },
                )
              : t('memoryInjections.notYet')}
          </p>
        </div>
        <div className="memory-injections-pills">
          {context && (
            <span className="memory-stat-pill tone-accent">
              <Sparkles size={11} aria-hidden="true" />
              {memories(activeCount)}
            </span>
          )}
          <span className="memory-stat-pill">{runs.length}</span>
        </div>
      </header>
      {!runs.length ? (
        <div className="memory-injections-empty">
          <p className="quiet-state">{t('memoryInjections.noRuns')}</p>
        </div>
      ) : (
        <ol className="memory-injections-runs" aria-label={t('memoryInjections.runs')}>
          {runs
            .slice()
            .reverse()
            .map((run) => (
              <li key={run.runId} className="memory-run-item">
                <details className="memory-run-card">
                  <summary className="memory-run-summary">
                    <ChevronRight size={13} className="memory-run-chevron" aria-hidden="true" />
                    <span className={`memory-outcome-pill outcome-${run.outcome}`}>
                      <strong>{t(`memoryInjections.outcome.${run.outcome}`)}</strong>
                    </span>
                    {run.outcome === 'injected' && (
                      <span className="memory-run-count">{memories(run.injected.length)}</span>
                    )}
                    <span className="memory-run-trigger">
                      {run.toolName || run.trigger || t('memoryInjections.turn')}
                    </span>
                    <time className="memory-run-time">{recoveryDate(run.at)}</time>
                  </summary>
                  <div className="memory-run-body">
                    {run.queryPreview && (
                      <p className="memory-injection-query">{run.queryPreview}</p>
                    )}
                    <div className="memory-run-metrics">
                      <span className="memory-metric-chip">
                        {t('memoryInjections.counts', {
                          candidates: run.candidates,
                          eligible: run.eligible,
                        })}
                      </span>
                      {run.minScore !== null && (
                        <span className="memory-metric-chip">
                          {t('memoryInjections.scoreBar', { score: run.minScore })}
                        </span>
                      )}
                      {run.injectedChars ? (
                        <span className="memory-metric-chip">
                          {t('memoryInjections.chars', { number: run.injectedChars })}
                        </span>
                      ) : null}
                    </div>
                    {run.rejected.length > 0 && (
                      <p className="memory-run-rejected">
                        {t('memoryInjections.rejected', {
                          list: run.rejected
                            .map((item) => `${item.gate} ${item.count}`)
                            .join(' · '),
                        })}
                      </p>
                    )}
                    {run.error && (
                      <p role="alert" className="session-error">
                        {run.error}
                      </p>
                    )}
                    {run.injected.length > 0 && (
                      <ul
                        className="memory-injected-list"
                        aria-label={t('memoryInjections.injectedList')}
                      >
                        {run.injected.map((memory) => (
                          <li key={memory.id} className="memory-injected-card">
                            <div className="memory-injected-meta">
                              <small className="memory-kind-badge">{memory.kind}</small>
                              {memory.score !== null && (
                                <small className="memory-score-badge">
                                  {t('memoryInjections.score', {
                                    score: displayDecimal(memory.score, 2),
                                  })}
                                </small>
                              )}
                            </div>
                            <span className="memory-injected-text">{memory.text}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              </li>
            ))}
        </ol>
      )}
    </section>
  );
}
