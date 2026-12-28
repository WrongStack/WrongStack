import { rosterGroup, rosterGroups, rosterRequirements } from '@wrongstack/webui-protocol';
import {
  BookOpen,
  Brain,
  Check,
  Copy,
  FileCode2,
  GitFork,
  LoaderCircle,
  Plus,
  RefreshCw,
  Settings2,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useDesktopText } from './desktop-i18n';
import { entries, record } from './engine-values';
import { MarkdownContent } from './MarkdownContent';
import { RosterDialogs } from './RosterDialogs';
import { RosterLearning } from './RosterLearning';
import { RosterSkills } from './RosterSkills';
import { type RosterRecord, rosterBudgetFields } from './roster-model';
import './project-agent-roster.css';
import { displayCount as count, displayLocale } from './display-dates';
import { Badge, Button } from './ui';

const RosterInheritance = lazy(() =>
  import('./RosterInheritance').then((module) => ({ default: module.RosterInheritance })),
);

import { date, plural } from './roster-display';
import { useProjectRoster } from './useProjectRoster';

const labels = {
  permanent: 'Permanent',
  specialists: 'On-demand',
  custom: 'Custom',
  system: 'System',
  unknown: 'Unreported',
};
export function ProjectAgentRoster(props: Parameters<typeof useProjectRoster>[0]) {
  const state = useProjectRoster(props);
  const {
    command,
    sessions,
    onPrepare,
    onNewSession,
    t,
    catalog,
    loaded,
    selected,
    setSelected,
    section,
    setSection,
    query,
    setQuery,
    filter,
    setFilter,
    group,
    setGroup,
    detailLoading,
    detailError,
    error,
    setError,
    notice,
    setNotice,
    busy,
    setCreate,
    setRuntime,
    setDocument,
    setConfirmation,
    setConfirmText,
    setInputs,
    targetSession,
    setTargetSession,
    improve,
    instruction,
    setImprove,
    setInstruction,
    graph,
    setGraph,
    visible,
    setVisible,
    inputStore,
    inputState,
    refresh,
    row,
    stats,
    customization,
    effective,
    run,
    link,
    shown,
  } = state;
  return (
    <section className="project-agent-roster" aria-label={t('roster.label')}>
      <header className="roster-hero">
        <div>
          <h1>{t('roster.title')}</h1>
          <p>{t('roster.intro')}</p>
        </div>
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => void run(refresh)}
          >
            <RefreshCw size={14} />
            {t('roster.refresh')}
          </Button>
          <Button type="button" variant="primary" onClick={() => setCreate(true)}>
            <Plus size={14} />
            {t('roster.create')}
          </Button>
        </div>
      </header>
      <div className="roster-summary" hidden={!loaded}>
        <span>
          <Users size={17} />
          <strong>{catalog.length}</strong>
          {t('roster.roles')}
        </span>
        <span>
          <GitFork size={17} />
          <strong>{catalog.filter((entry) => entry['custom'] === true).length}</strong>
          {t('roster.projectCreated')}
        </span>
        <span>
          <Brain size={17} />
          <strong>
            {catalog
              .reduce((sum, entry) => sum + Number(record(entry['stats'])['entryCount'] ?? 0), 0)
              .toLocaleString(displayLocale())}
          </strong>
          {t('roster.recordedDirectives')}
        </span>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={busy || !catalog.some((entry) => record(entry['stats'])['exists'] === true)}
          onClick={() => {
            setConfirmation({ action: 'reset', role: '*' });
            setConfirmText('');
          }}
        >
          {t('roster.resetAll')}
        </Button>
      </div>
      {error && (
        <p role="alert" className="session-error">
          {error}
        </p>
      )}
      {inputState.error && (
        <p role="alert" className="session-error">
          {inputState.error}
        </p>
      )}
      {inputState.review && (
        <div className="roster-confirm" role="alert">
          <p>{t('roster.notesConflict')}</p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => void inputStore.resolve('local')}
          >
            {t('roster.keepWindowNotes')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const saved = inputState.review?.value ?? {};
              void inputStore.resolve('saved').then((ok) => {
                if (ok) setInputs(structuredClone(saved));
              });
            }}
          >
            {t('roster.useSavedNotes')}
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="composer-notice">
          <Check size={14} />
          {notice}
        </p>
      )}
      <div className="roster-workbench">
        <aside className="roster-catalog">
          <label>
            Activation
            <select
              value={group}
              onChange={(event) => {
                setGroup(event.target.value);
                setVisible(100);
              }}
            >
              <option value="all">All roles ({catalog.length})</option>
              {rosterGroups.map((g) => {
                const total = catalog.filter((r) => rosterGroup(r['placement']) === g).length;
                return total > 0 ? (
                  <option key={g} value={g}>
                    {labels[g]} ({total})
                  </option>
                ) : null;
              })}
            </select>
          </label>
          <label>
            {t('roster.find')}
            <input
              aria-label={t('roster.searchLabel')}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setVisible(100);
              }}
              placeholder={t('roster.searchPlaceholder')}
            />
          </label>
          <label>
            {t('roster.catalog')}
            <select
              aria-label={t('roster.filterLabel')}
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              <option value="all">{t('roster.filter.all')}</option>
              <option value="builtin">{t('roster.filter.builtin')}</option>
              <option value="custom">{t('roster.filter.custom')}</option>
              <option value="modified">{t('roster.filter.modified')}</option>
            </select>
          </label>
          {!loaded ? (
            <p role="status">
              <LoaderCircle className="spin" size={16} />
              {t('roster.loading')}
            </p>
          ) : shown.length ? (
            <>
              {shown.slice(0, visible).map((entry) => (
                <button
                  type="button"
                  className="roster-catalog-card"
                  aria-pressed={selected === entry['role']}
                  key={String(entry['role'])}
                  onClick={() => {
                    setSelected(String(entry['role']));
                    setRuntime(false);
                    setDocument(null);
                  }}
                >
                  <span>
                    <strong>{String(entry['name'] ?? entry['role'])}</strong>
                    <small>
                      {entry['placement']
                        ? labels[rosterGroup(entry['placement'])]
                        : entry['custom']
                          ? t('roster.kind.project')
                          : entry['systemProtected']
                            ? t('roster.kind.builtin')
                            : t('roster.kind.data')}
                    </small>
                  </span>
                  <code>{String(entry['role'])}</code>
                  <p>{String(entry['summary'] ?? '')}</p>
                  <footer>
                    <span>{t('roster.declaredTools', { count: Number(entry['tools'] ?? 0) })}</span>
                    <span>
                      {t('roster.directivesCount', {
                        count: plural(record(entry['stats'])['entryCount']),
                      })}
                    </span>
                  </footer>
                </button>
              ))}
              {shown.length > visible && (
                <Button type="button" variant="secondary" onClick={() => setVisible(visible + 100)}>
                  {t('roster.showMore', { count: shown.length - visible })}
                </Button>
              )}
            </>
          ) : (
            <p>{t('roster.noMatch')}</p>
          )}
        </aside>
        <div className="roster-inspector">
          {!row && !loaded ? null : !row ? (
            <div className="roster-empty">
              <Users size={36} />
              <h2>{t('roster.choose')}</h2>
              <p>{t('roster.chooseHelp')}</p>
            </div>
          ) : (
            <>
              <header className="roster-role-header">
                <div>
                  <span className="eyebrow">
                    {row['systemProtected']
                      ? t('roster.eyebrow.builtin')
                      : t('roster.eyebrow.project')}{' '}
                    · {selected}
                  </span>
                  <h2>{String(row['name'] ?? selected)}</h2>
                  <Badge tone="neutral">{labels[rosterGroup(row['placement'])]}</Badge>
                  {rosterRequirements(row['requiredSkills']).length > 0 && (
                    <p>
                      Required: <code>{rosterRequirements(row['requiredSkills']).join(', ')}</code>
                    </p>
                  )}
                  {row['dispatchMode'] === 'explicit' && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() =>
                        void run(async () => {
                          await navigator.clipboard.writeText('/delegate --role=' + selected + ' ');
                          setNotice(t('roster.instructionCopied'));
                        })
                      }
                    >
                      <Copy size={14} /> Copy /delegate command
                    </Button>
                  )}
                  <p>{String(row['summary'] ?? '')}</p>
                  {Boolean(row['baseRole']) && (
                    <small>{t('roster.basedOn', { role: String(row['baseRole']) })}</small>
                  )}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setGraph(!graph)}
                >
                  <GitFork size={14} />
                  {graph ? t('roster.hideInheritance') : t('roster.inheritance')}
                </Button>
              </header>
              {graph && (
                <Suspense fallback={<p>{t('roster.openingInheritance')}</p>}>
                  <RosterInheritance catalog={catalog} selected={selected} onSelect={setSelected} />
                </Suspense>
              )}
              <nav className="roster-sections" aria-label={t('roster.sectionsLabel')}>
                {(['overview', 'learning', 'skills'] as const).map((id) => (
                  <button
                    type="button"
                    key={id}
                    aria-current={section === id ? 'page' : undefined}
                    onClick={() => setSection(id)}
                  >
                    {t(`roster.section.${id}`)}
                  </button>
                ))}
              </nav>
              {detailLoading && (
                <p role="status">
                  <LoaderCircle className="spin" size={14} />
                  {t('roster.reading', { role: selected })}
                </p>
              )}
              {detailError && (
                <p role="alert" className="session-error">
                  {detailError}
                </p>
              )}
              {section === 'overview' && (
                <>
                  <div className="roster-role-actions">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={detailLoading || !Object.keys(customization).length}
                      onClick={() => setDocument({ kind: 'identity' })}
                    >
                      <BookOpen size={14} />
                      {t('roster.readIdentity')}
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={
                        detailLoading ||
                        !Object.keys(customization).length ||
                        customization['configState'] === 'unreadable'
                      }
                      onClick={() => setRuntime(true)}
                    >
                      <Settings2 size={14} />
                      {t('roster.editRuntime')}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => props.onOpenFile(`.wrongstack/agents/${selected}/config.json`)}
                    >
                      <FileCode2 size={14} />
                      {t('roster.configFile')}
                    </Button>
                  </div>
                  {customization['configState'] === 'unreadable' && (
                    <p className="session-error" role="alert">
                      {t('roster.configUnreadable')}
                    </p>
                  )}
                  <section className="roster-facts">
                    <h3>{t('roster.documents')}</h3>
                    <dl>
                      <dt>{t('roster.localIdentity')}</dt>
                      <dd>
                        {stats['hasIdentity'] === true
                          ? t('roster.present')
                          : stats['hasIdentity'] === false
                            ? t('roster.notStored')
                            : t('roster.notReported')}
                      </dd>
                      <dt>{t('roster.runtimeConfig')}</dt>
                      <dd>
                        {typeof customization['configState'] === 'string'
                          ? t(`roster.configState_${customization['configState']}`, {
                              defaultValue: customization['configState'],
                            })
                          : t('roster.loadingValue')}
                      </dd>
                      <dt>{t('roster.knowledgeChecklist')}</dt>
                      <dd>
                        {stats['hasKnowledge'] === true
                          ? t('roster.present')
                          : t('roster.notStored')}
                      </dd>
                      <dt>{t('roster.lastLearning')}</dt>
                      <dd>{date(stats['lastCapture']) || t('roster.notRecorded')}</dd>
                      <dt>{t('roster.taskTypes')}</dt>
                      <dd>
                        {Array.isArray(row['taskTypes']) && row['taskTypes'].length
                          ? row['taskTypes'].join(', ')
                          : t('roster.catalogDefault')}
                      </dd>
                    </dl>
                  </section>
                  <ResolvedRosterRuntime value={effective} />
                  <section className="roster-improve">
                    <h3>{t('roster.improveTitle')}</h3>
                    <p>{t('shellText.rosterImprove')}</p>
                    <textarea
                      aria-label={t('roster.improveLabel')}
                      value={improve}
                      onChange={(event) => setImprove(event.target.value)}
                      placeholder={t('roster.improvePlaceholder')}
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={busy || !improve.trim()}
                      onClick={() =>
                        void run(async () => {
                          const reply = await command(
                            'agent-roster.llm-improve',
                            { role: selected, prompt: improve },
                            ['agent-roster.llm-improve'],
                          );
                          if (typeof reply['instruction'] !== 'string')
                            throw Error(t('roster.noImprovement'));
                          setInstruction(reply['instruction']);
                        })
                      }
                    >
                      <Sparkles size={14} />
                      {t('roster.prepareImprovement')}
                    </Button>
                  </section>
                </>
              )}
              {section === 'learning' && <RosterLearning state={state} />}
              {section === 'skills' && <RosterSkills state={state} />}
              {instruction && (
                <section
                  className="roster-prepared-instruction"
                  aria-label={t('roster.preparedLabel')}
                >
                  <h3>{t('roster.prepared')}</h3>
                  <MarkdownContent text={instruction} onLink={link} />
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(instruction)
                        .then(() => setNotice(t('roster.instructionCopied')))
                        .catch((error) => setError(String(error)))
                    }
                  >
                    <Copy size={14} />
                    {t('roster.copyInstruction')}
                  </Button>
                  <label>
                    {t('roster.conversation')}
                    <select
                      aria-label={t('roster.conversationLabel')}
                      value={targetSession}
                      onChange={(event) => setTargetSession(event.target.value)}
                    >
                      <option value="">{t('roster.chooseConversation')}</option>
                      {sessions
                        .filter((session) => session.kind === 'agent')
                        .map((session) => (
                          <option key={session.id} value={session.id}>
                            {session.title}
                          </option>
                        ))}
                    </select>
                  </label>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!targetSession}
                    onClick={() => onPrepare(targetSession, instruction)}
                  >
                    {t('roster.appendDraft')}
                  </Button>
                  <Button type="button" variant="secondary" onClick={onNewSession}>
                    {t('roster.newConversation')}
                  </Button>
                </section>
              )}
              <footer className="roster-role-maintenance">
                <Button
                  type="button"
                  variant="danger"
                  disabled={busy || stats['exists'] !== true}
                  onClick={() => {
                    setConfirmation({ action: 'reset', role: selected });
                    setConfirmText('');
                  }}
                >
                  <Trash2 size={14} />
                  {t('roster.resetRole')}
                </Button>
              </footer>
            </>
          )}
        </div>
      </div>
      <RosterDialogs state={state} />
    </section>
  );
}
function ResolvedRosterRuntime({ value }: { value: RosterRecord }) {
  const { t } = useDesktopText();
  if (!Object.keys(value).length)
    return <p className="field-help">{t('roster.runtimeUnavailable')}</p>;
  const budget = record(value['budget']),
    availability = record(value['availability']),
    policy = record(value['modelPolicy']);
  const names = (key: string) =>
    Array.isArray(value[key])
      ? value[key].join(', ') || t('roster.emptyList')
      : t('roster.noStaticList');
  return (
    <section className="roster-resolved">
      <h3>{t('roster.resolvedTitle')}</h3>
      <dl>
        {[
          [t('roster.rt.provider'), value['provider']],
          [t('roster.rt.model'), value['model']],
          [t('roster.rt.fallback'), value['fallbackProfile']],
          [t('roster.rt.cwd'), value['cwd']],
          [t('roster.rt.worktree'), value['worktree']],
        ].map(([label, value]) => (
          <div key={String(label)}>
            <dt>{String(label)}</dt>
            <dd>{value === null || value === undefined ? t('roster.inherit') : String(value)}</dd>
          </div>
        ))}
        {rosterBudgetFields.map(({ key, label }) => (
          <div key={key}>
            <dt>{t(`roster.budget.${key}`, { defaultValue: label })}</dt>
            <dd>{count(budget[key])}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>{t('roster.toolsSummary')}</summary>
        <dl>
          <dt>{t('roster.declaredToolsLabel')}</dt>
          <dd>{names('tools')}</dd>
          <dt>{t('roster.roleSkills')}</dt>
          <dd>{names('skillNames')}</dd>
          <dt>{t('roster.capabilityRequests')}</dt>
          <dd>{names('capabilities')}</dd>
          <dt>{t('roster.allowedCapabilities')}</dt>
          <dd>{names('allowedCapabilities')}</dd>
        </dl>
      </details>
      {Object.keys(policy).length > 0 && (
        <details>
          <summary>
            {t('roster.policyTitle', {
              mode: policy['strict'] ? t('roster.enforced') : t('roster.advisory'),
            })}
          </summary>
          <p>
            {t('roster.allowed', {
              targets: entries(policy['allowed'])
                .map((target) => `${target['provider']}/${target['model']}`)
                .join(', '),
            })}
          </p>
          <p>
            {t('roster.fallbackOrder', {
              targets:
                entries(policy['fallbacks'])
                  .map((target) => `${target['provider']}/${target['model']}`)
                  .join(' → ') || t('roster.noneDeclared'),
            })}
          </p>
        </details>
      )}
      {Object.keys(availability).length > 0 && (
        <p className="roster-policy-note">
          {t('roster.availability', {
            timezone: String(availability['timezone']),
            days: Array.isArray(availability['days'])
              ? availability['days'].map((day) => t(`roster.day.${Number(day)}`)).join(', ')
              : '',
            start: String(availability['start']),
            end: String(availability['end']),
            mode: String(availability['mode']),
          })}
        </p>
      )}
    </section>
  );
}
