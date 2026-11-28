import { FilePlus, GitBranch } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import type { EngineCommand } from './engine-operations';

interface GitInfo {
  branch: string;
  ahead: number;
  behind: number;
  added: number;
  deleted: number;
  untracked: number;
}

const count = (value: unknown) => (typeof value === 'number' && value > 0 ? value : 0);

/** The engine's `git.info` reply, or null outside a repository (no branch). */
function gitInfo(reply: Record<string, unknown>): GitInfo | null {
  const branch = typeof reply['branch'] === 'string' ? reply['branch'] : '';
  if (!branch) return null;
  return {
    branch,
    ahead: count(reply['ahead']),
    behind: count(reply['behind']),
    added: count(reply['added']),
    deleted: count(reply['deleted']),
    untracked: count(reply['untracked']),
  };
}

/** The repository line of the WebUI's dock: branch, commits ahead/behind, changed lines, new files. */
function GitSummary({ info, onOpen }: { info: GitInfo; onOpen?: (() => void) | undefined }) {
  const { t } = useDesktopText();
  const Chip = onOpen ? 'button' : 'span';
  return (
    <Chip
      {...(onOpen ? { type: 'button' as const, onClick: onOpen } : {})}
      className="git-chip"
      title={t('shellText.git.branch', { name: info.branch })}
    >
      <GitBranch size={11} />
      <strong>{info.branch}</strong>
      {info.ahead > 0 && (
        <span title={t('shellText.git.ahead', { count: info.ahead })}>↑{info.ahead}</span>
      )}
      {info.behind > 0 && (
        <span title={t('shellText.git.behind', { count: info.behind })}>↓{info.behind}</span>
      )}
      {info.added > 0 && (
        <span className="git-added" title={t('shellText.git.added', { count: info.added })}>
          +{info.added}
        </span>
      )}
      {info.deleted > 0 && (
        <span className="git-deleted" title={t('shellText.git.deleted', { count: info.deleted })}>
          −{info.deleted}
        </span>
      )}
      {info.untracked > 0 && (
        // "3?" read as a broken value; a new-file mark says what the number counts.
        <span
          className="git-untracked"
          title={t('shellText.git.untracked', { count: info.untracked })}
        >
          <FilePlus size={11} aria-hidden="true" />
          {info.untracked}
        </span>
      )}
    </Chip>
  );
}

/**
 * Reads the conversation's repository state now and then every minute while the window is
 * visible. The WebUI polls every 30 seconds; here every reply is also written to the
 * conversation's journal, so the desktop asks half as often and not while hidden.
 */
export function GitChip({
  command,
  connected,
  onOpen,
}: {
  command: EngineCommand;
  connected: boolean;
  /** Makes the chip a button, e.g. to the Changes view. */
  onOpen?: (() => void) | undefined;
}) {
  const [info, setInfo] = useState<GitInfo | null>(null);
  useEffect(() => {
    if (!connected) return;
    let live = true;
    let seq = 0;
    const read = () => {
      const mySeq = ++seq;
      void command('git.info', {}, ['git.info']).then(
        (reply) => {
          if (live && mySeq === seq) setInfo(gitInfo(reply));
        },
        () => {
          // A failed read keeps the last known state; the next poll tries again.
        },
      );
    };
    read();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') read();
    }, 60_000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [command, connected]);
  return info ? <GitSummary info={info} onOpen={onOpen} /> : null;
}
