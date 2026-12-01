import { ArrowUpRight, LoaderCircle, Plus, ShieldCheck, Terminal, Workflow, X } from 'lucide-react';
import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { Modal } from './Modal';
import { openPreview } from './platform';
import { isSessionPromptVariant, SESSION_PROMPT_VARIANTS } from './session-open';
import { Button } from './ui';
import type { DesktopController } from './useDesktop';
import { WorkspacePalette } from './WorkspacePalette';
import './workspace-dialogs.css';

export function WorkspaceDialogs({ vm }: { vm: DesktopController }) {
  const { t } = useDesktopText();
  const {
    snapshot,
    dialog,
    setDialog,
    pending,
    sessionProject,
    setSessionProject,
    kind,
    setKind,
    title,
    setTitle,
    workdir,
    setWorkdir,
    promptVariant,
    setPromptVariant,
    preview,
    setPreview,
    run,
    createSession,
  } = vm;
  const [previewDevtools, setPreviewDevtools] = useState(false);
  if (dialog === 'palette') return <WorkspacePalette vm={vm} />;
  return (
    <>
      {' '}
      {dialog && (
        <Modal
          onClose={() => setDialog(null)}
          className={dialog === 'session' ? 'new-session-dialog' : undefined}
        >
          <header>
            <div>
              {dialog !== 'session' && (
                <span className="eyebrow">{t('workspaceDialog.eyebrow')}</span>
              )}
              <h2 id="dialog-title">
                {dialog === 'session' ? t('topbar.newSession') : t('workspaceDialog.title.preview')}
              </h2>
            </div>
            <Button
              variant="icon"
              size="icon-sm"
              title={t('workspaceDialog.close')}
              aria-label={t('workspaceDialog.close')}
              onClick={() => setDialog(null)}
            >
              <X size={17} />
            </Button>
          </header>
          {dialog === 'session' && (
            <form
              className="new-session-form"
              onSubmit={(e) => {
                e.preventDefault();
                void createSession();
              }}
            >
              <div className="new-session-fields">
                <label>
                  {t('workspaceDialog.project')}
                  <select
                    required
                    value={sessionProject}
                    onChange={(e) => setSessionProject(e.target.value)}
                  >
                    {snapshot.projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="kind-picker">
                  <button
                    type="button"
                    aria-pressed={kind === 'agent'}
                    className={kind === 'agent' ? 'picked' : ''}
                    onClick={() => setKind('agent')}
                  >
                    <Workflow size={20} />
                    <strong>{t('workspaceDialog.agent')}</strong>
                    <span>{t('workspaceDialog.agentBody')}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={kind === 'terminal'}
                    className={kind === 'terminal' ? 'picked' : ''}
                    onClick={() => setKind('terminal')}
                  >
                    <Terminal size={20} />
                    <strong>{t('workspaceDialog.terminal')}</strong>
                    <span>{t('workspaceDialog.terminalBody')}</span>
                  </button>
                </div>
                {kind === 'agent' && (
                  <label>
                    {t('workspaceDialog.prompt')}
                    <select
                      aria-label={t('workspaceDialog.prompt')}
                      required
                      value={promptVariant}
                      onChange={(e) => {
                        if (isSessionPromptVariant(e.target.value))
                          setPromptVariant(e.target.value);
                      }}
                    >
                      {SESSION_PROMPT_VARIANTS.map((variant) => (
                        <option key={variant} value={variant}>
                          {t(`workspaceDialog.variants.${variant}`)}
                        </option>
                      ))}
                    </select>
                    <span className="field-hint">{t('workspaceDialog.promptHelp')}</span>
                  </label>
                )}
                <label>
                  {t('workspaceDialog.sessionName')}{' '}
                  <span className="field-hint">{t('workspaceDialog.optional')}</span>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={
                      kind === 'agent'
                        ? t('workspaceDialog.placeholderAgent')
                        : t('workspaceDialog.placeholderTerminal')
                    }
                    maxLength={200}
                  />
                </label>
                <label>
                  {t('workspaceDialog.workdir')}{' '}
                  <span className="field-hint">{t('workspaceDialog.workdirHint')}</span>
                  <input
                    value={workdir}
                    onChange={(e) => setWorkdir(e.target.value)}
                    placeholder={t('workspaceDialog.projectRoot')}
                  />
                </label>
                <p className="form-note">
                  <ShieldCheck size={14} />
                  {t('workspaceDialog.permissions')}
                </p>
              </div>
              <footer className="new-session-actions">
                <Button variant="secondary" size="md" onClick={() => setDialog(null)}>
                  {t('shellText.cancel')}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="md"
                  disabled={pending || !sessionProject}
                >
                  {pending ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} />}
                  {kind === 'agent'
                    ? t('workspaceDialog.createAgent')
                    : t('workspaceDialog.createTerminal')}
                </Button>
              </footer>
            </form>
          )}
          {dialog === 'preview' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await openPreview(preview, previewDevtools);
                  setDialog(null);
                });
              }}
            >
              <label>
                {t('workspaceDialog.previewUrl')}
                <input
                  type="url"
                  required
                  value={preview}
                  onChange={(e) => setPreview(e.target.value)}
                  placeholder="http://localhost:3000"
                />
              </label>
              <label className="form-check">
                <input
                  type="checkbox"
                  checked={previewDevtools}
                  onChange={(e) => setPreviewDevtools(e.target.checked)}
                />
                {t('workspaceDialog.devtools')}
              </label>
              <p className="form-note">{t('workspaceDialog.previewNote')}</p>
              <Button type="submit" variant="primary" size="md" className="w-full">
                {t('workspaceDialog.openPreview')}
                <ArrowUpRight size={15} />
              </Button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
