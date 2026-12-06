import { Folder } from 'lucide-react';
import { useDesktopText } from './desktop-i18n';
import { desktopVersion } from './desktop-version';
import { displayPath } from './display-path';
import type { Project } from './model';
import { TooltipHint } from './ui';
import './desktop-chrome.css';

/**
 * The window's bottom line: where the open project lives on disk, then the version, the live
 * sessions and the engine connection.
 */
export function DesktopStatusBar({
  project,
  connected,
  liveCount,
  onShowLive,
}: {
  project: Project | undefined;
  connected: boolean;
  liveCount: number;
  onShowLive: () => void;
}) {
  const { t } = useDesktopText();
  const connection = t(connected ? 'topbar.connected' : 'topbar.disconnected');
  const version = desktopVersion();
  // Keep the canonical project root intact; only the label uses ordinary Windows spelling.
  const displayRoot = project?.root === undefined ? undefined : displayPath(project.root);
  return (
    <footer className="desktop-status-bar select-none">
      <div className="desktop-status-context">
        {displayRoot && (
          <TooltipHint label={displayRoot} side="top" align="start">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-ds-muted transition-colors hover:text-ds-ink">
              <Folder size={12} aria-hidden="true" className="shrink-0" />
              <span>{displayRoot}</span>
            </span>
          </TooltipHint>
        )}
      </div>
      <div className="desktop-status-meta">
        {version && (
          <span className="desktop-status-version font-ds-mono text-[10.5px] text-ds-subtle">
            v{version}
          </span>
        )}
        {version && (liveCount > 0 || true) && (
          <span className="desktop-status-sep" aria-hidden="true" />
        )}
        {liveCount > 0 && (
          <>
            <TooltipHint label={t('topbar.liveTitle')} side="top">
              <button
                type="button"
                data-ds="true"
                className="desktop-status-live inline-flex h-5 items-center gap-1.5 rounded-ds-pill bg-ds-accent-soft px-2 text-[11px] font-medium text-ds-accent-ink tabular-nums transition-colors hover:bg-[color-mix(in_oklab,var(--accent)_22%,var(--base))]"
                onClick={onShowLive}
              >
                <span
                  aria-hidden="true"
                  className="desktop-status-live-dot size-1.5 rounded-ds-pill bg-ds-accent"
                />
                {t('topbar.live', { count: liveCount })}
              </button>
            </TooltipHint>
            <span className="desktop-status-sep" aria-hidden="true" />
          </>
        )}
        <TooltipHint label={connection} side="top" align="end">
          <span
            className="desktop-status-connection inline-flex items-center gap-1.5 rounded-ds-pill px-1.5 py-0.5 text-[11px] text-ds-muted"
            role="status"
            aria-label={connection}
            data-connected={connected}
          >
            <i aria-hidden="true" className="rounded-ds-pill" />
            <span>{connection}</span>
          </span>
        </TooltipHint>
      </div>
    </footer>
  );
}
