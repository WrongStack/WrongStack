import { Copy, X } from 'lucide-react';
import { Trans } from 'react-i18next';
import { useDesktopText } from './desktop-i18n';
import { Modal } from './Modal';
import { surfaceI18n } from './surface-i18n';
import { Button } from './ui';

interface Props {
  dialog: 'create' | 'install' | 'uninstall' | 'leave';
  scope: 'project' | 'profile';
  selectedName: string;
  busy: boolean;
  error: string;
  draft: string;
  name: string;
  description: string;
  installRef: string;
  setName: (value: string) => void;
  setDescription: (value: string) => void;
  setRef: (value: string) => void;
  setNotice: (value: string) => void;
  setError: (value: string) => void;
  onClose: () => void;
  onDiscard: () => void;
  confirm: () => void;
}
export function SkillLibraryDialog({
  dialog,
  scope,
  selectedName,
  busy,
  error,
  draft,
  name,
  description,
  installRef,
  setName,
  setDescription,
  setRef,
  setNotice,
  setError,
  onClose,
  onDiscard,
  confirm,
}: Props) {
  const { t } = useDesktopText();
  return (
    <Modal
      className="skill-dialog"
      title={
        dialog === 'create'
          ? t('skillLib.dialog.create')
          : dialog === 'install'
            ? t('skillLib.dialog.install')
            : dialog === 'leave'
              ? t('skillLib.dialog.leave')
              : t('skillLib.dialog.uninstall')
      }
      onClose={() => {
        if (!busy) onClose();
      }}
    >
      <header>
        <h2>
          {dialog === 'create'
            ? t('skillLib.heading.create')
            : dialog === 'install'
              ? t('skillLib.installGit')
              : dialog === 'leave'
                ? t('skillLib.heading.leave')
                : t('skillLib.dialog.uninstall')}
        </h2>
        <Button
          type="button"
          variant="icon"
          size="icon-sm"
          aria-label={t('skillLib.closeDialog')}
          disabled={busy}
          onClick={() => onClose()}
        >
          <X size={17} />
        </Button>
      </header>
      {error && (
        <p className="session-error" role="alert">
          {error}
        </p>
      )}
      {dialog === 'leave' ? (
        <>
          <p>{t('skillLib.leaveHelp')}</p>
          <footer>
            <Button
              type="button"
              variant="secondary"
              onClick={() =>
                void navigator.clipboard
                  .writeText(draft)
                  .then(() => setNotice(t('skillLib.draftCopied')))
                  .catch((e) => setError(String(e)))
              }
            >
              <Copy size={13} />
              {t('skillLib.copyDraft')}
            </Button>
            <Button type="button" variant="secondary" onClick={() => onClose()}>
              {t('skillLib.keepEditing')}
            </Button>
            <Button
              type="button"
              variant="danger-solid"
              onClick={() => {
                onDiscard();
              }}
            >
              {t('skillLib.discardDraft')}
            </Button>
          </footer>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void confirm();
          }}
        >
          {dialog === 'create' ? (
            <>
              <p>
                {scope === 'profile' ? t('skillLib.createProfile') : t('skillLib.createProject')}
              </p>
              <label>
                {t('skillLib.name')}
                <input
                  aria-label={t('skillLib.nameLabel')}
                  placeholder="review-project-boundaries"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  pattern="[a-z0-9]+(-[a-z0-9]+)*"
                  required
                  maxLength={100}
                />
              </label>
              <label>
                {t('skillLib.description')}
                <textarea
                  aria-label={t('skillLib.descriptionLabel')}
                  placeholder={t('skillLib.descriptionPlaceholder')}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  maxLength={1024}
                  rows={4}
                />
              </label>
            </>
          ) : dialog === 'install' ? (
            <>
              <p>
                {scope === 'profile' ? t('skillLib.installProfile') : t('skillLib.installProject')}
              </p>
              <label>
                {t('skillLib.gitSource')}
                <input
                  aria-label={t('skillLib.gitLabel')}
                  placeholder="owner/repository or https://github.com/owner/repository"
                  value={installRef}
                  onChange={(e) => setRef(e.target.value)}
                  required
                />
              </label>
            </>
          ) : (
            <p>
              <Trans
                i18n={surfaceI18n}
                ns="desktop"
                i18nKey={
                  scope === 'profile' ? 'skillLib.uninstallProfile' : 'skillLib.uninstallProject'
                }
                values={{ name: selectedName }}
                components={{ strong: <strong /> }}
              />
            </p>
          )}
          <footer>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => onClose()}>
              {t('skillLib.cancel')}
            </Button>
            <Button
              type="submit"
              variant={dialog === 'uninstall' ? 'danger-solid' : 'primary'}
              disabled={busy}
            >
              {busy
                ? t('skillLib.working')
                : dialog === 'create'
                  ? t('skillLib.dialog.create')
                  : dialog === 'install'
                    ? t('skillLib.dialog.install')
                    : t('skillLib.dialog.uninstall')}
            </Button>
          </footer>
        </form>
      )}
    </Modal>
  );
}
