import { Check, Eye, FilePlus2, FolderPlus, GitBranch, RefreshCw, Search } from 'lucide-react';
import { FileContentSearch } from './FileContentSearch';
import { fileErrorText } from './file-model';
import type { FileWorkspaceModel } from './file-workspace-model';
import { Button, TooltipHint } from './ui';

export function FileWorkspaceToolbar({ model }: { model: FileWorkspaceModel }) {
  const {
    command,
    mode,
    t,
    folder,
    search,
    setSearch,
    busy,
    error,
    notice,
    setNotice,
    setHistory,
    includeIgnored,
    setIncludeIgnored,
    contentSearch,
    setContentSearch,
    setSearchSelection,
    recoverable,
    changes,
    reload,
    openFile,
    run,
    startAction,
  } = model;
  return (
    <>
      <header className="file-workspace-toolbar">
        {/* The breadcrumb above already names the page ("Files", "Changes"); this bar repeated it
            ("Files · Project workspace"). Changes keeps the one fact it adds, its count. */}
        <div className="file-workspace-location">
          {mode === 'changes' && (
            <>
              <GitBranch size={16} />
              <span>{t('fileView.changedFiles', { count: changes.length })}</span>
            </>
          )}
        </div>
        <div className="file-workspace-search">
          <Search size={14} />
          <input
            aria-label={t('fileView.searchLabel')}
            placeholder={t('fileView.searchPlaceholder')}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {mode === 'files' && (
          <Button variant="secondary" size="xs" onClick={() => setContentSearch(true)}>
            <Search size={13} />
            {t('fileView.searchContents')}
          </Button>
        )}
        <Button variant="secondary" size="xs" onClick={() => setHistory(true)}>
          <GitBranch size={13} />
          {t('fileView.history')}
        </Button>
        {mode === 'files' ? (
          <>
            <TooltipHint label={t('fileView.newFile')}>
              <Button
                variant="icon"
                size="icon-sm"
                aria-label={t('fileView.newFile')}
                onClick={() => startAction('file')}
              >
                <FilePlus2 size={15} />
              </Button>
            </TooltipHint>
            <TooltipHint label={t('fileView.newFolder')}>
              <Button
                variant="icon"
                size="icon-sm"
                aria-label={t('fileView.newFolder')}
                onClick={() => startAction('directory')}
              >
                <FolderPlus size={15} />
              </Button>
            </TooltipHint>
          </>
        ) : (
          <Button
            variant="primary"
            size="xs"
            disabled={!changes.some((file) => file['staged']) || busy}
            onClick={() => startAction('commit')}
          >
            <Check size={13} />
            {t('fileView.commitStaged')}
          </Button>
        )}
        <TooltipHint label={t('fileView.refresh')}>
          <Button
            variant="icon"
            size="icon-sm"
            aria-label={t('fileView.refresh')}
            disabled={busy}
            onClick={() => void run(reload)}
          >
            <RefreshCw size={14} />
          </Button>
        </TooltipHint>
        <TooltipHint label={t('fileView.showIgnoredTitle')}>
          <Button
            variant="icon"
            size="icon-sm"
            className={includeIgnored ? 'bg-ds-accent-soft text-ds-accent-ink' : undefined}
            aria-label={t('fileView.showIgnored')}
            aria-pressed={includeIgnored}
            disabled={busy}
            onClick={() => setIncludeIgnored(!includeIgnored)}
          >
            <Eye size={14} />
          </Button>
        </TooltipHint>
      </header>
      {contentSearch && (
        <FileContentSearch
          command={command}
          folder={folder}
          includeIgnored={includeIgnored}
          onClose={() => setContentSearch(false)}
          onOpen={(path, line) => {
            setContentSearch(false);
            setSearchSelection({ path, line, id: crypto.randomUUID() });
            void openFile(path);
            setNotice(t('fileView.searchMatch', { path, line }));
          }}
        />
      )}
      {error && (
        <p className="file-workspace-error" role="alert">
          {fileErrorText(error, t)}
        </p>
      )}
      {notice && (
        <p className="file-workspace-notice" role="status">
          <Check size={12} />
          {notice}
        </p>
      )}
      {recoverable.length > 0 && (
        <details className="file-draft-recovery">
          <summary>{t('fileView.drafts', { count: recoverable.length })}</summary>
          <p>
            {t('fileView.draftsHelp')}
            {recoverable.length === 500 && ` ${t('fileView.draftsCapped')}`}
          </p>
          {recoverable.map((path) => (
            <button
              key={path}
              type="button"
              className="button secondary"
              onClick={() => void openFile(path)}
            >
              {path}
            </button>
          ))}
        </details>
      )}
    </>
  );
}
