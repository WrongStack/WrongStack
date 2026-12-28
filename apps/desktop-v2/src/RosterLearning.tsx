import { BookOpen, Pencil, Plus, Sparkles } from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import { displayCount as count, displayDecimal } from './display-dates';
import { durationText, entries, record } from './engine-values';
import { MarkdownContent } from './MarkdownContent';
import { RosterKnowledgeChecklist } from './RosterKnowledgeChecklist';
import { date, plural, string } from './roster-display';
import type { RosterRecord } from './roster-model';
import { Button } from './ui';
import type { RosterState } from './useProjectRoster';
export function RosterLearning({ state }: { state: RosterState }) {
  const {
    command,
    t,
    selected,
    detail,
    setNotice,
    busy,
    setDocument,
    setConfirmation,
    roleInput,
    teach,
    capture,
    overlap,
    setOverlap,
    updateInput,
    setTeach,
    directiveQuery,
    setDirectiveQuery,
    refresh,
    stats,
    run,
    link,
  } = state;
  return (
    <>
      <RosterKnowledgeChecklist key={selected} role={selected} command={command} disabled={busy} />
      <div className="roster-learning-metrics">
        {[
          [t('roster.metric.directives'), stats['entryCount']],
          [t('roster.metric.bufferBytes'), stats['totalBytes']],
          [t('roster.metric.lifetime'), stats['lifetimeCaptureCount']],
          [t('roster.metric.applied'), stats['appliedEntryCount']],
          [t('roster.metric.dead'), stats['deadEntryCount']],
          [t('roster.metric.measured'), stats['measuredEntryCount']],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <strong>{count(value)}</strong>
            <span>{String(label)}</span>
          </div>
        ))}
      </div>
      <p className="roster-policy-note">
        {t('roster.lift', {
          lift:
            typeof stats['directiveLift'] === 'number'
              ? displayDecimal(stats['directiveLift'], 3)
              : t('roster.notEnoughEvidence'),
          rate:
            typeof stats['directiveHitRate'] === 'number'
              ? `${displayDecimal(stats['directiveHitRate'] * 100, 1)}%`
              : t('roster.notMeasured'),
        })}
      </p>
      <div className="roster-role-actions">
        <Button type="button" variant="secondary" onClick={() => setDocument({ kind: 'learned' })}>
          <Pencil size={14} />
          {t('roster.editDirectives')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setDocument({ kind: 'consolidated' })}
        >
          <BookOpen size={14} />
          {t('roster.consolidated')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || typeof stats['learningEnabled'] !== 'boolean'}
          onClick={() =>
            void run(async () => {
              const current = await command('agent-roster.stats', { role: selected }, [
                'agent-roster.stats',
              ]);
              if (current['learningEnabled'] !== stats['learningEnabled'])
                throw Error(t('roster.policyChanged'));
              await command(
                'agent-roster.update-learning',
                { role: selected, enabled: !stats['learningEnabled'] },
                ['agent-roster.update-learning'],
              );
              await refresh();
              setNotice(
                stats['learningEnabled'] ? t('roster.learningPaused') : t('roster.learningEnabled'),
              );
            })
          }
        >
          {stats['learningEnabled'] === true
            ? t('roster.pauseLearning')
            : t('roster.enableLearning')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => setConfirmation({ action: 'optimize', role: selected })}
        >
          <Sparkles size={14} />
          {t('roster.optimizeLearning')}
        </Button>
        {stats['isConsolidated'] === true && (
          <Button
            type="button"
            variant="danger"
            onClick={() => setConfirmation({ action: 'clear-consolidated', role: selected })}
          >
            {t('roster.clearConsolidated')}
          </Button>
        )}
      </div>
      <section className="roster-teach">
        <h3>{t('roster.teachTitle')}</h3>
        <p>{t('roster.teachHelp')}</p>
        <textarea
          aria-label={t('roster.teachLabel')}
          value={teach}
          onChange={(event) => setTeach(event.target.value)}
        />
        <Button
          type="button"
          variant="primary"
          disabled={busy || !teach.trim()}
          onClick={() =>
            void run(async () => {
              await command('agent-roster.append-learned', { role: selected, content: teach }, [
                'agent-roster.append-learned',
              ]);
              await refresh();
              updateInput((current) => ({
                teach: current.teach === teach ? '' : current.teach,
              }));
              setNotice(t('roster.directiveUpdated'));
            })
          }
        >
          <Plus size={14} />
          {t('roster.addInstruction')}
        </Button>
      </section>
      <AutoOptimizeStatus data={record(detail['agent-roster.auto-optimize-status'])} />
      <section className="roster-facts">
        <h3>{t('roster.recordTitle')}</h3>
        <dl>
          <dt>{t('roster.lastCapture')}</dt>
          <dd>
            {date(stats['lastCapture']) || t('roster.notRecorded')}
            {string(stats['lastCaptureSource']) && ` · ${stats['lastCaptureSource']}`}
          </dd>
          <dt>{t('roster.captureWindow')}</dt>
          <dd>
            {t('roster.captures', {
              count: plural(stats['sessionCaptureCount']),
              cooldown:
                typeof stats['cooldownRemainingMs'] === 'number'
                  ? `${Math.ceil(stats['cooldownRemainingMs'] / 1000)} s`
                  : t('roster.notReported'),
            })}
          </dd>
          <dt>{t('roster.routedSkills')}</dt>
          <dd>{t('roster.directivesCount', { count: plural(stats['skilledEntryCount']) })}</dd>
          <dt>{t('roster.recommendation')}</dt>
          <dd>
            {stats['needsSummarization'] === true
              ? t('roster.bufferReady')
              : stats['needsSummarization'] === false
                ? t('roster.noRecommendation')
                : t('roster.notReported')}
          </dd>
          {Object.entries(record(record(detail['agent-roster.read-consolidated'])['metadata']))
            .filter(([name]) =>
              [
                'consolidatedAt',
                'sourceEntryCount',
                'sourceBytes',
                'consolidatedBytes',
                'trigger',
                'model',
                'pruned',
              ].includes(name),
            )
            .map(([name, value]) => (
              <div className="roster-consolidation-fact" key={name}>
                <dt>{t(`roster.fact.${name}`)}</dt>
                <dd>
                  {name === 'consolidatedAt'
                    ? date(value) || t('roster.notRecorded')
                    : typeof value === 'boolean'
                      ? value
                        ? t('roster.yes')
                        : t('roster.no')
                      : String(value)}
                </dd>
              </div>
            ))}
        </dl>
      </section>
      <details className="roster-capture">
        <summary>{t('roster.captureTitle')}</summary>
        <p className="field-help">{t('roster.captureHelp')}</p>
        <textarea
          aria-label={t('roster.captureLabel')}
          value={capture}
          onChange={(event) => updateInput({ capture: event.target.value })}
        />
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !capture.trim()}
          onClick={() =>
            void run(async () => {
              const result = await command(
                'agent-roster.capture',
                { role: selected, output: capture },
                ['agent-roster.capture'],
              );
              updateInput((current) => ({
                captureResult: result,
                ...(Number(result['captured']) > 0 && current.capture === capture
                  ? { capture: '' }
                  : {}),
              }));
              await refresh();
            })
          }
        >
          {t('roster.captureButton')}
        </Button>
        {roleInput.captureResult && (
          <p role="status">
            {t('roster.captureResult', {
              status: String(roleInput.captureResult['status']),
              captured: count(roleInput.captureResult['captured']),
              skipped: count(roleInput.captureResult['skipped']),
            })}
            {roleInput.captureResult['reason']
              ? ` · ${String(roleInput.captureResult['reason'])}`
              : ''}
          </p>
        )}
      </details>
      <section className="roster-overlap">
        <h3>{t('roster.overlapTitle')}</h3>
        <p className="field-help">{t('roster.overlapHelp')}</p>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              const result = await command('agent-roster.conflicts', {}, [
                'agent-roster.conflicts',
              ]);
              setOverlap(entries(result['conflicts']));
            })
          }
        >
          {t('roster.checkOverlap')}
        </Button>
        {overlap && (
          <>
            <p>
              {t('shellText.rosterOverlap', {
                count: overlap.filter(
                  (item) => item['roleA'] === selected || item['roleB'] === selected,
                ).length,
                role: selected,
                total: overlap.length,
              })}
            </p>
            {overlap
              .filter((item) => item['roleA'] === selected || item['roleB'] === selected)
              .map((item, index) => (
                <article key={index}>
                  <header>
                    <strong>
                      {String(item['roleA'])} ↔ {String(item['roleB'])}
                    </strong>
                    <small>
                      {typeof item['similarity'] === 'number'
                        ? t('roster.textOverlap', {
                            percent: displayDecimal(item['similarity'] * 100, 0),
                          })
                        : t('roster.notMeasured')}
                    </small>
                  </header>
                  <blockquote>{String(item['snippetA'])}</blockquote>
                  <blockquote>{String(item['snippetB'])}</blockquote>
                  <small>
                    {t('roster.detected', {
                      date: date(item['detectedAt']) || t('roster.notRecorded'),
                    })}
                  </small>
                </article>
              ))}
          </>
        )}
      </section>
      <label>
        {t('roster.findDirective')}
        <input
          aria-label={t('roster.searchDirectives')}
          value={directiveQuery}
          onChange={(event) => setDirectiveQuery(event.target.value)}
        />
      </label>
      <div className="roster-directives">
        {entries(record(detail['agent-roster.read-learned'])['directives'])
          .filter((entry) =>
            `${entry['what']} ${entry['why']} ${entry['how']} ${entry['skill']}`
              .toLowerCase()
              .includes(directiveQuery.toLowerCase()),
          )
          .map((entry, index) => (
            <details key={String(entry['key'] ?? index)}>
              <summary>
                <span>{String(entry['category'] ?? t('roster.directive'))}</span>
                {String(entry['what'] ?? '')}
              </summary>
              <dl>
                <dt>{t('roster.why')}</dt>
                <dd>{String(entry['why'] ?? t('roster.notRecorded'))}</dd>
                <dt>{t('roster.how')}</dt>
                <dd>
                  <MarkdownContent
                    text={String(entry['how'] ?? t('roster.notRecorded'))}
                    onLink={link}
                  />
                </dd>
                <dt>{t('roster.skill')}</dt>
                <dd>{String(entry['skill'] ?? t('roster.roleLevel'))}</dd>
                <dt>{t('roster.captured')}</dt>
                <dd>{date(entry['capturedAt']) || t('roster.notRecorded')}</dd>
                <dt>{t('roster.applied')}</dt>
                <dd>
                  {count(entry['applied'] ?? 0)} / {count(entry['wins'] ?? 0)}
                </dd>
                <dt>{t('roster.control')}</dt>
                <dd>
                  {count(entry['skipped'] ?? 0)} / {count(entry['skippedWins'] ?? 0)}
                </dd>
              </dl>
            </details>
          ))}
      </div>
      <details className="roster-retired">
        <summary>
          {t('roster.retired', {
            count: entries(record(detail['agent-roster.quarantine'])['retired']).length,
          })}
        </summary>
        {entries(record(detail['agent-roster.quarantine'])['retired']).map((entry, index) => (
          <article key={index}>
            <p>{String(entry['what'] ?? '')}</p>
            {Boolean(entry['skill']) && (
              <small>{t('roster.skillOf', { skill: String(entry['skill']) })}</small>
            )}
          </article>
        ))}
      </details>
    </>
  );
}
const AUTO_REASONS = new Set([
  'disabled',
  'learning-paused',
  'too-few-entries',
  'below-threshold',
  'cooling-down',
  'size',
  'pending-skills',
]);
function AutoOptimizeStatus({ data }: { data: RosterRecord }) {
  const { t, i18n } = useDesktopText();
  const entry = entries(data['roles'])[0],
    policy = record(data['policy']);
  return entry ? (
    <section className="roster-policy-note">
      <h3>{t('roster.auto.title')}</h3>
      <p>
        {t(entry['eligible'] === true ? 'roster.auto.eligible' : 'roster.auto.waiting', {
          reason: AUTO_REASONS.has(String(entry['reason']))
            ? t(`roster.auto.reason.${String(entry['reason'])}`)
            : String(entry['reason']),
        })}
      </p>
      <small>
        {t('roster.auto.policy', {
          entries: count(policy['minEntries']),
          bytes: count(policy['thresholdBytes']),
          interval: durationText(policy['minIntervalMs'], i18n.language),
        })}
      </small>
    </section>
  ) : null;
}
