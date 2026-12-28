import { displayCount as count, displayDecimal } from './display-dates';
import { entries, record } from './engine-values';
import { Badge, Button } from './ui';
import type { RosterState } from './useProjectRoster';
export function RosterSkills({ state }: { state: RosterState }) {
  const {
    command,
    t,
    selected,
    detail,
    setNotice,
    busy,
    setDocument,
    setConfirmation,
    refresh,
    run,
  } = state;
  return (
    <section className="roster-skill-layer">
      <header>
        <h3>{t('roster.skillsTitle')}</h3>
        <p>
          Required skills cannot be removed. Preferred skills are ranked suggestions, not a record
          of what loaded.
        </p>
      </header>
      {entries(record(detail['agent-roster.skills'])['skills']).map((entry) => {
        const skill = String(entry['skill']),
          affinity = record(entry['affinity']);
        return (
          <article key={skill}>
            <header>
              <div>
                <h4>{skill}</h4>
                <small>
                  {entry['required']
                    ? 'Required'
                    : entry['eager'] === true
                      ? 'Preferred'
                      : t('roster.candidate')}{' '}
                  ·{' '}
                  {t('roster.score', {
                    score:
                      typeof entry['score'] === 'number'
                        ? displayDecimal(entry['score'], 2)
                        : t('roster.notReported'),
                  })}
                </small>
              </div>
              <Badge tone={entry['developed'] ? 'accent' : 'neutral'}>
                {entry['developed'] ? t('roster.projectAddendum') : t('roster.baseSkill')}
              </Badge>
            </header>
            {Boolean(entry['blocked']) && (
              <p className="session-error">
                {t('roster.loadRefused', { reason: String(entry['blocked']) })}
              </p>
            )}
            <p>
              {t('roster.affinity', {
                learned: count(affinity['learned']),
                loaded: count(affinity['loaded']),
                succeeded: count(affinity['succeeded']),
                failed: count(affinity['failed']),
                pinned: affinity['pinned'] === true ? t('roster.yes') : t('roster.no'),
              })}
            </p>
            <div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setDocument({ kind: 'skill', skill })}
              >
                {t('roster.editAddendum')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={busy || entry['required'] === true}
                onClick={() =>
                  void run(async () => {
                    await command(
                      'agent-roster.pin-skill',
                      { role: selected, skill, pinned: affinity['pinned'] !== true },
                      ['agent-roster.pin-skill'],
                    );
                    await refresh();
                    setNotice(
                      affinity['pinned']
                        ? t('roster.skillUnpinned', { skill })
                        : t('roster.skillPinned', { skill }),
                    );
                  })
                }
              >
                {affinity['pinned'] ? t('roster.unpin') : t('roster.pin')}
              </Button>
              {entry['developed'] === true && (
                <Button
                  type="button"
                  variant="danger"
                  onClick={() => setConfirmation({ action: 'clear-skill', role: selected, skill })}
                >
                  {t('roster.clearAddendum')}
                </Button>
              )}
            </div>
          </article>
        );
      })}
    </section>
  );
}
