import { useGitInfo } from '@/hooks/useGitInfo';
import { useAppTranslation } from '@/i18n';

/**
 * Isolation is on by default, but a folder without git has no worktrees: the
 * tasks then change the files directly. Say it before the run, not after.
 */
export function NoRepositoryNote() {
  const { t } = useAppTranslation();
  const info = useGitInfo();
  // No answer yet is not "no repository".
  if (!info || info.branch) return null;
  return (
    <p
      role="note"
      className="shrink-0 border-b border-warning/40 bg-warning/10 px-4 py-1.5 text-xs text-foreground"
    >
      {t('activity:sddWizard.noRepository')}
    </p>
  );
}
