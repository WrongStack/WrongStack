import { Activity, ArrowRight, Folder, FolderPlus, Plus } from 'lucide-react';
import { AppearanceSettings } from './AppearanceSettings';
import { useDesktopText } from './desktop-i18n';
import { displayDateTime } from './display-dates';
import { EngineCleanup } from './EngineCleanup';
import { isLive } from './model';
import { addProject, native } from './platform';
import { Badge, Button, TooltipHint } from './ui';
import type { DesktopController } from './useDesktop';

export function ProjectViews({ vm }: { vm: DesktopController }) {
  const { t } = useDesktopText();
  const { snapshot, section, run, newSession, jumpToSession } = vm;
  return (
    <>
      {' '}
      {section === 'projects' && (
        <div className="projects-grid">
          {snapshot.projects.map((p, i) => (
            <article className="project-card" key={p.id}>
              <span className={`large-symbol color-${i % 4}`}>
                <Folder size={24} />
              </span>
              <h2>{p.name}</h2>
              <p className="mono">{p.root.replace(/^\\\\\?\\/, '')}</p>
              <div className="project-card-stats flex flex-wrap items-center gap-1.5">
                <Badge
                  tone={
                    snapshot.sessions.some((s) => s.projectId === p.id && isLive(s))
                      ? 'accent'
                      : 'neutral'
                  }
                  dot={snapshot.sessions.some((s) => s.projectId === p.id && isLive(s))}
                >
                  {t('projects.active', {
                    count: snapshot.sessions.filter((s) => s.projectId === p.id && isLive(s))
                      .length,
                  })}
                </Badge>
                <Badge tone="neutral">
                  {t('projects.sessions', {
                    count: snapshot.sessions.filter((s) => s.projectId === p.id).length,
                  })}
                </Badge>
              </div>
              <footer>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    vm.openProjectPage(p.id);
                  }}
                >
                  {t('projects.open')}
                  <ArrowRight size={14} />
                </Button>
                <TooltipHint label={t('explorer.newSession')}>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    aria-label={t('explorer.newSession')}
                    onClick={() => newSession(p.id)}
                  >
                    <Plus size={15} />
                  </Button>
                </TooltipHint>
              </footer>
            </article>
          ))}
          <button
            type="button"
            data-ds="true"
            className="project-card add-card"
            disabled={!native}
            onClick={() => void run(addProject)}
          >
            <FolderPlus size={30} />
            <strong>{t('projects.connect')}</strong>
            <span>{t('projects.select')}</span>
          </button>
        </div>
      )}
      {section === 'activity' && native && <EngineCleanup />}
      {section === 'activity' && (
        <section className="timeline">
          {snapshot.sessions.map((s) => (
            <button type="button" key={s.id} onClick={() => jumpToSession(s)}>
              <span className={`status-dot ${s.status}`} />
              <div>
                <strong>{s.title}</strong>
                <p>
                  {snapshot.projects.find((p) => p.id === s.projectId)?.name} ·{' '}
                  {t(`kind.${s.kind}`, { defaultValue: s.kind })} ·{' '}
                  {t(`status.${s.status}`, { defaultValue: s.status })}
                  {s.exitCode !== null ? ` · ${t('activity.exit', { code: s.exitCode })}` : ''}
                </p>
              </div>
              <time>{displayDateTime(s.updatedAt)}</time>
              <ArrowRight size={16} />
            </button>
          ))}
          {!snapshot.sessions.length && (
            // The same empty state as mission control, not a bare line under a divider.
            <div className="empty-state">
              <div className="empty-illustration">
                <Activity size={32} />
              </div>
              <p>{t('activity.empty')}</p>
            </div>
          )}
        </section>
      )}
      {section === 'engine' && <AppearanceSettings vm={vm} />}
    </>
  );
}
