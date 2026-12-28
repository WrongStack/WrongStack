import { rosterGroup, rosterRequirements } from '@wrongstack/webui-protocol';
import { X } from 'lucide-react';
import { lazy, Suspense } from 'react';
import { Modal } from './Modal';
import { RosterDocument } from './RosterDocument';
import { Button } from './ui';
import type { RosterState } from './useProjectRoster';
export function RosterDialogs({ state }: { state: RosterState }) {
  const {
    command,
    projectId,
    projectName,
    t,
    catalog,
    selected,
    setSelected,
    setSection,
    setQuery,
    setFilter,
    tools,
    skills,
    error,
    setError,
    setNotice,
    busy,
    create,
    setCreate,
    createInput,
    createDraft,
    setCreateDraft,
    runtime,
    setRuntime,
    document,
    setDocument,
    confirmation,
    setConfirmation,
    confirmText,
    setConfirmText,
    refresh,
    row,
    customization,
    effective,
    run,
    link,
    confirm,
  } = state;
  return (
    <>
      {runtime && row && (
        <Suspense fallback={<p role="status">{t('roster.openingEditor')}</p>}>
          <RosterRuntimeEditor
            key={`${projectId}:${selected}`}
            projectId={projectId}
            role={selected}
            snapshot={customization}
            effective={effective}
            requiredSkills={rosterRequirements(row['requiredSkills'])}
            toolNames={tools}
            skillNames={skills}
            command={command}
            onClose={() => setRuntime(false)}
            onSaved={() => void refresh().catch((error) => setError(String(error)))}
          />
        </Suspense>
      )}
      {document && row && (
        <RosterDocument
          key={`${projectId}:${selected}:${document.kind}:${document.skill ?? ''}`}
          projectId={projectId}
          role={selected}
          kind={document.kind}
          skill={document.skill ?? ''}
          command={command}
          onLink={link}
          onClose={() => setDocument(null)}
          onSaved={() => void refresh().catch((error) => setError(String(error)))}
        />
      )}
      {create && (
        <Modal
          title={t('roster.createTitle')}
          onClose={() => {
            if (!busy) setCreate(false);
          }}
        >
          <form
            className="roster-create"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const taskTypes = createDraft.taskTypes
                  .split(/[,\n]/)
                  .map((value) => value.trim())
                  .filter(Boolean);
                if (!createDraft.name.trim() || !createDraft.purpose.trim() || !taskTypes.length)
                  throw Error(t('roster.createMissing'));
                const result = await command(
                  'agent-roster.create',
                  { ...createDraft, role: createDraft.role.trim() || undefined, taskTypes },
                  ['agent-roster.create'],
                );
                await refresh();
                setSelected(String(result['role']));
                setQuery('');
                setFilter('all');
                setSection('overview');
                setCreate(false);
                setCreateDraft({
                  name: '',
                  role: '',
                  purpose: '',
                  taskTypes: '',
                  baseRole: 'generic',
                });
                setNotice(t('roster.created'));
              });
            }}
          >
            <header>
              <h2>{t('roster.create')}</h2>
              <Button
                type="button"
                variant="icon"
                size="icon-sm"
                aria-label={t('roster.closeCreate')}
                disabled={busy}
                onClick={() => setCreate(false)}
              >
                <X size={18} />
              </Button>
            </header>
            {createInput.notice}
            {createInput.restored && (createDraft.name || createDraft.purpose) && (
              <p className="roster-policy-note" role="status">
                {t('roster.restored')}
              </p>
            )}
            <p>{t('roster.createHelp')}</p>
            {error && (
              <p role="alert" className="session-error">
                {error}
              </p>
            )}
            {(['name', 'role', 'purpose', 'taskTypes'] as const).map((key) => (
              <label key={key} htmlFor={`${projectId}-new-role-${key}`}>
                {t(`roster.field.${key}`)}
                {key === 'purpose' || key === 'taskTypes' ? (
                  <textarea
                    id={`${projectId}-new-role-${key}`}
                    aria-label={t('roster.newRoleField', { field: key })}
                    value={createDraft[key as keyof typeof createDraft]}
                    onChange={(event) =>
                      setCreateDraft({ ...createDraft, [key]: event.target.value })
                    }
                  />
                ) : (
                  <input
                    id={`${projectId}-new-role-${key}`}
                    aria-label={t('roster.newRoleField', { field: key })}
                    value={createDraft[key as keyof typeof createDraft]}
                    onChange={(event) =>
                      setCreateDraft({ ...createDraft, [key]: event.target.value })
                    }
                  />
                )}
              </label>
            ))}
            <label>
              {t('roster.baseRole')}
              <select
                aria-label={t('roster.baseRoleLabel')}
                value={createDraft.baseRole}
                onChange={(event) =>
                  setCreateDraft({ ...createDraft, baseRole: event.target.value })
                }
              >
                {catalog
                  .filter((entry) => entry['placement'] !== 'system' || entry['role'] === 'generic')
                  .map((entry) => (
                    <option key={String(entry['role'])} value={String(entry['role'])}>
                      {String(entry['name'])} · {String(entry['role'])} ·{' '}
                      {rosterGroup(entry['placement'])}
                    </option>
                  ))}
              </select>
            </label>
            <footer>
              <Button type="submit" variant="primary" disabled={busy}>
                {t('roster.create')}
              </Button>
            </footer>
          </form>
        </Modal>
      )}
      {confirmation && (
        <Modal
          title={
            confirmation.action === 'reset'
              ? t('roster.resetAll')
              : confirmation.action === 'optimize'
                ? t('roster.confirm.optimize')
                : t('roster.confirm.clear')
          }
          onClose={() => {
            if (!busy) setConfirmation(null);
          }}
        >
          <div className="roster-confirm-dialog">
            <h2>
              {confirmation.action === 'reset'
                ? t('roster.resetAll')
                : confirmation.action === 'optimize'
                  ? t('roster.confirm.optimize')
                  : t('roster.confirm.clear')}
            </h2>
            <p>
              {confirmation.action === 'reset'
                ? confirmation.role === '*'
                  ? t('roster.confirm.resetAllBody')
                  : t('roster.confirm.resetRoleBody', { role: confirmation.role })
                : confirmation.action === 'optimize'
                  ? t('roster.confirm.optimizeBody', { role: confirmation.role })
                  : confirmation.skill
                    ? t('roster.confirm.clearSkillBody', {
                        skill: confirmation.skill,
                        role: confirmation.role,
                      })
                    : t('roster.confirm.clearBody', { role: confirmation.role })}
            </p>
            {confirmation.action === 'reset' && (
              <label>
                {t('roster.confirm.type', {
                  name: confirmation.role === '*' ? projectName : confirmation.role,
                })}
                <input
                  aria-label={t('roster.confirm.typeLabel')}
                  value={confirmText}
                  onChange={(event) => setConfirmText(event.target.value)}
                />
              </label>
            )}
            {error && (
              <p className="session-error" role="alert">
                {error}
              </p>
            )}
            <footer>
              <Button
                type="button"
                variant="secondary"
                disabled={busy}
                onClick={() => setConfirmation(null)}
              >
                {t('fileView.cancel')}
              </Button>
              <Button
                type="button"
                variant={confirmation.action === 'optimize' ? 'primary' : 'danger-solid'}
                disabled={
                  busy ||
                  (confirmation.action === 'reset' &&
                    confirmText !== (confirmation.role === '*' ? projectName : confirmation.role))
                }
                onClick={() => void run(confirm)}
              >
                {t('roster.confirm.action')}
              </Button>
            </footer>
          </div>
        </Modal>
      )}
    </>
  );
}
const RosterRuntimeEditor = lazy(() =>
  import('./RosterRuntimeEditor').then((module) => ({ default: module.RosterRuntimeEditor })),
);
