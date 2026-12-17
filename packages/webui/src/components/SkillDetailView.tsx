/**
 * SkillDetailView — displays the selected skill's content in the main content area.
 * Shown when currentView === 'skill'.
 */

import {
  ArrowUpRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  FolderOpen,
  Globe,
  Loader2,
  PanelRight,
  Pencil,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { lazy, Suspense, useCallback } from 'react';
import rehypeHighlight from 'rehype-highlight';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAppTranslation } from '@/i18n';
import { scaledPx } from '@/lib/fonts';
import { cn } from '@/lib/utils';
import { LazyMarkdown as ReactMarkdown } from './MessageBubble/LazyMarkdown.js';
import { markdownComponents } from './MessageBubble/utils';
import { ScopeBadge } from './SidePanel/SkillsListScope.js';
import { EmptyState } from './ui/empty-state';
import { useSkillDetail } from './use-skill-detail.js';

/** Lazy-loaded code editor — only needed when the user enters edit mode. */
const TextareaCodeEditor = lazy(() => import('@uiw/react-textarea-code-editor'));
const HEADER_ACTION =
  'inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50 pointer-coarse:size-11';

/** Derive a skill name from a related filename like "api-design/SKILL.save.md" → "api-design" */
function skillNameFromFile(fileName: string): string | null {
  const match = fileName.match(/^(.+?)\/SKILL(?:\.save)?\.md$/);
  return match ? match[1] : null;
}

export function SkillDetailView(props0: { className?: string }) {
  const { t } = useAppTranslation();
  const {
    selectedSkill,
    writable,
    repository,
    canUpdate,
    canUninstall,
    originTool,
    handleClose,
    className,
    handleCopySourceUrl,
    copiedSourceUrl,
    updateResult,
    handleCheckForUpdates,
    handleApplyUpdate,
    checkingForUpdates,
    editMode,
    handleExportSkill,
    handleStartEdit,
    setUninstallConfirmSkill,
    navHistory,
    handleBreadcrumbBack,
    historyIndex,
    handleBreadcrumbForward,
    isNavigatingBack,
    setSkillsState,
    skillsStateRef,
    setEditMode,
    setEditContent,
    setUpdateResult,
    skillContent,
    findSkillByName,
    handleNavigateToSkill,
    contentLoading,
    editStats,
    charsWarning,
    draftSavedAt,
    draftRestored,
    editError,
    handleDiscardDraft,
    handleCancelEdit,
    setSplitPreview,
    splitPreview,
    handleSaveEdit,
    editSaving,
    editContent,
    skillScrollRef,
    contentError,
    reloadContent,
    uninstallConfirmSkill,
    uninstalling,
    handleUninstallSkill,
  } = useSkillDetail(props0);
  const focusEditor = useCallback((editor: HTMLTextAreaElement | null) => {
    editor?.focus();
  }, []);

  if (!selectedSkill) {
    return (
      <EmptyState
        icon={<BookOpen className="h-6 w-6" />}
        title={t('activity:skillDetail.noSkillSelected')}
        description={t('activity:skillDetail.selectSkillHint')}
        action={{ label: t('activity:skillDetail.goToChat'), onClick: handleClose }}
        className={className}
      />
    );
  }

  return (
    <div
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto overscroll-contain bg-[hsl(var(--surface-2)/0.45)] p-3 md:overflow-hidden',
        className,
      )}
    >
      {/* Header */}
      <div className="shrink-0 rounded-xl border border-border/70 bg-card/75 p-4 shadow-sm">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-start gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <h1 className="wrap-anywhere text-base font-semibold">{selectedSkill.name}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {selectedSkill.version && (
                    <span className="min-w-0 wrap-anywhere text-xs text-muted-foreground">
                      v{selectedSkill.version}
                    </span>
                  )}
                  <ScopeBadge source={selectedSkill.source} />
                  {originTool && (
                    <span className="text-xs text-muted-foreground">{originTool}</span>
                  )}
                </div>
              </div>
            </div>
            <p className="mt-2 line-clamp-2 wrap-anywhere text-sm text-muted-foreground">
              {selectedSkill.description || selectedSkill.trigger}
            </p>

            {/* Source URL */}
            {repository ? (
              <div className="mt-2 flex min-w-0 items-center gap-1">
                <a
                  href={repository}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  title={t('activity:skillDetail.openSourceRepo')}
                >
                  <Globe className="h-3 w-3 shrink-0" />
                  <span className="truncate font-mono">{selectedSkill.sourceUrl}</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopySourceUrl}
                  className="flex shrink-0 items-center text-muted-foreground transition-colors hover:text-foreground"
                  title={t('activity:skillDetail.copySourceUrl')}
                >
                  {copiedSourceUrl ? (
                    <Check className="h-3 w-3 text-success" />
                  ) : (
                    <Copy className="h-3 w-3" />
                  )}
                </button>
              </div>
            ) : selectedSkill.sourceUrl ? (
              <code className="mt-2 block wrap-anywhere text-xs text-muted-foreground">
                {selectedSkill.sourceUrl}
              </code>
            ) : null}

            {/* Trigger keywords */}
            {selectedSkill.scope.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {selectedSkill.scope.map((s) => (
                  <span
                    key={s}
                    className="min-w-0 rounded bg-muted px-1.5 py-0.5 wrap-anywhere text-[10px] text-muted-foreground"
                  >
                    {s}
                  </span>
                ))}
              </div>
            )}

            {/* Update result */}
            {canUpdate && updateResult && (
              <div role="status" className="mt-2 space-y-1 wrap-anywhere text-xs">
                {updateResult.available?.some(
                  (item) => item.name === selectedSkill.name && item.scope === selectedSkill.source,
                ) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {t('activity:techStackStatus.update_available_safe')}
                    <button
                      type="button"
                      className="rounded-md border border-border px-2 py-1 hover:bg-accent"
                      disabled={checkingForUpdates || uninstalling || editMode}
                      onClick={handleApplyUpdate}
                    >
                      {t('common:action.apply')}
                    </button>
                  </div>
                )}
                {updateResult.updated.length > 0 && (
                  <div className="text-success">
                    {t('activity:skillDetail.updatedLabel', {
                      list: updateResult.updated
                        .map((u) => `${u.name} (${u.oldRef} → ${u.newRef})`)
                        .join(', '),
                    })}
                  </div>
                )}
                {updateResult.unchanged.length > 0 && (
                  <div className="text-muted-foreground">
                    {t('activity:skillDetail.upToDateLabel', {
                      list: updateResult.unchanged.join(', '),
                    })}
                  </div>
                )}
                {updateResult.errors.length > 0 && (
                  <div className="text-destructive">
                    {t('activity:skillDetail.errorsLabel', {
                      list: updateResult.errors
                        .map((e) => `${e.name ? `${e.name}: ` : ''}${e.error}`)
                        .join('; '),
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-1 lg:ml-auto lg:shrink-0 lg:justify-end">
            {/* Check for updates (WrongStack-managed installed skills only) */}
            {canUpdate && (
              <button
                type="button"
                onClick={handleCheckForUpdates}
                disabled={checkingForUpdates || uninstalling || editMode}
                className={cn(HEADER_ACTION, 'hover:bg-accent hover:text-foreground')}
                title={t('activity:skillDetail.checkUpdatesTitle')}
              >
                {checkingForUpdates ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
              </button>
            )}

            {/* Export (any non-bundled skill) */}
            {selectedSkill.source !== 'bundled' && !editMode && (
              <button
                type="button"
                onClick={handleExportSkill}
                className={cn(HEADER_ACTION, 'hover:bg-accent hover:text-foreground')}
                title={t('activity:skillDetail.exportTitle')}
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            )}
            {/* Edit (WrongStack-managed only — foreign/bundled are read-only) */}
            {writable && !editMode && (
              <button
                type="button"
                onClick={handleStartEdit}
                disabled={!skillContent || checkingForUpdates}
                className={cn(HEADER_ACTION, 'hover:bg-accent hover:text-foreground')}
                title={t('activity:skillDetail.editTitle')}
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Uninstall (WrongStack-managed only) */}
            {canUninstall && !editMode && (
              <button
                type="button"
                disabled={checkingForUpdates || uninstalling}
                onClick={() => setUninstallConfirmSkill(selectedSkill)}
                className={cn(HEADER_ACTION, 'hover:bg-destructive/10 hover:text-destructive')}
                title={t('activity:skillDetail.uninstallTitle')}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}

            {/* Close */}
            <button
              type="button"
              onClick={handleClose}
              className={cn(HEADER_ACTION, 'hover:bg-accent hover:text-foreground')}
              title={t('activity:skillDetail.closeTitle')}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Breadcrumb navigation */}
        {navHistory.length > 1 && (
          <div className="mt-3 flex min-w-0 items-center gap-1 rounded-lg border border-border/60 bg-muted/35 px-2 py-1">
            <button
              type="button"
              onClick={handleBreadcrumbBack}
              disabled={historyIndex <= 0}
              className={cn(
                'rounded p-1 transition-colors',
                historyIndex <= 0
                  ? 'text-muted-foreground/65 cursor-not-allowed'
                  : 'hover:bg-accent text-muted-foreground cursor-pointer',
              )}
              title={t('activity:skillDetail.backTitle')}
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleBreadcrumbForward}
              disabled={historyIndex >= navHistory.length - 1}
              className={cn(
                'rounded p-1 transition-colors',
                historyIndex >= navHistory.length - 1
                  ? 'text-muted-foreground/65 cursor-not-allowed'
                  : 'hover:bg-accent text-muted-foreground cursor-pointer',
              )}
              title={t('activity:skillDetail.forwardTitle')}
            >
              <ChevronRight className="h-4 w-4" />
            </button>
            <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto text-xs">
              {navHistory.map((skill, idx) => (
                <span key={skill.name + idx} className="flex items-center shrink-0">
                  {idx > 0 && (
                    <ChevronRight className="h-3 w-3 text-muted-foreground/65 mx-0.5 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (idx < historyIndex) {
                        isNavigatingBack.current = true;
                        setSkillsState({
                          ...skillsStateRef.current,
                          selectedSkill: skill,
                          historyIndex: idx,
                        });
                        setEditMode(false);
                        setEditContent('');
                        setUpdateResult(null);
                      }
                    }}
                    className={cn(
                      'hover:text-primary cursor-pointer transition-colors',
                      idx === historyIndex ? 'text-primary font-medium' : 'text-muted-foreground',
                    )}
                  >
                    {skill.name}
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Related files + References bar */}
      {skillContent &&
        (skillContent.relatedFiles.length > 0 || skillContent.references.length > 0) && (
          <div className="shrink-0 space-y-2 rounded-xl border border-border/70 bg-card/70 px-4 py-3 shadow-sm">
            {skillContent.relatedFiles.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <FolderOpen className="h-3 w-3" />
                  <span className="font-medium uppercase tracking-wide">
                    {t('activity:skillDetail.relatedFiles')}
                  </span>
                </div>
                {skillContent.relatedFiles.map((file) => {
                  const derivedName = skillNameFromFile(file);
                  const linkedSkill = derivedName ? findSkillByName(derivedName) : undefined;
                  return linkedSkill ? (
                    <button
                      key={file}
                      type="button"
                      onClick={() => handleNavigateToSkill(derivedName!)}
                      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-border/70 bg-background/60 px-1.5 py-0.5 text-left text-[10px] text-foreground transition-colors hover:border-primary/40 hover:bg-primary/10"
                      title={t('activity:skillDetail.goToSkillTitle', { name: derivedName! })}
                    >
                      <ArrowUpRight className="size-2.5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere">{file}</span>
                    </button>
                  ) : (
                    <span
                      key={file}
                      className="min-w-0 rounded-md border border-border/70 bg-background/60 px-1.5 py-0.5 wrap-anywhere text-[10px] text-muted-foreground"
                    >
                      {file}
                    </span>
                  );
                })}
              </div>
            )}

            {skillContent.references.length > 0 && (
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                  <FileText className="h-3 w-3" />
                  <span className="font-medium uppercase tracking-wide">
                    {t('activity:skillDetail.references')}
                  </span>
                </div>
                {skillContent.references.map((ref) => {
                  const derivedName = skillNameFromFile(ref) ?? ref.replace(/\.md$/, '');
                  const linkedSkill = findSkillByName(derivedName);
                  return linkedSkill ? (
                    <button
                      key={ref}
                      type="button"
                      onClick={() => handleNavigateToSkill(derivedName)}
                      className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-primary/20 bg-primary/15 px-1.5 py-0.5 text-left text-[10px] text-foreground transition-colors hover:border-primary/30 hover:bg-primary/20"
                      title={t('activity:skillDetail.goToSkillTitle', { name: derivedName })}
                    >
                      <ArrowUpRight className="size-2.5 shrink-0" />
                      <span className="min-w-0 wrap-anywhere">{derivedName}</span>
                    </button>
                  ) : (
                    <span
                      key={ref}
                      className="min-w-0 rounded-md bg-muted px-1.5 py-0.5 wrap-anywhere text-[10px] text-muted-foreground"
                    >
                      {derivedName}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {/* Content */}
      <div className="min-w-0 shrink-0 overflow-hidden rounded-xl border border-border/70 bg-card/70 shadow-sm md:min-h-0 md:flex-1">
        {contentLoading ? (
          <div
            role="status"
            className="flex h-full min-h-40 flex-col items-center justify-center p-6 text-center text-muted-foreground md:min-h-0"
          >
            <Loader2 className="mx-auto mb-2 h-6 w-6 animate-spin text-primary" />
            <p>{t('activity:skillDetail.loadingContent')}</p>
          </div>
        ) : editMode ? (
          <div className="flex h-full min-h-0 min-w-0 flex-col">
            {/* Edit toolbar */}
            <div className="flex shrink-0 flex-col gap-2 border-b border-border/70 bg-muted/30 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <span className="min-w-0 wrap-anywhere text-xs text-muted-foreground">
                  {t('activity:skillDetail.editingLabel', { name: selectedSkill.name })}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {t('activity:skillDetail.editStats', {
                    lines: editStats.lines,
                    words: editStats.words,
                    chars: editStats.chars,
                  })}
                </span>
                {charsWarning && (
                  <span
                    className={`text-xs tabular-nums ${
                      charsWarning.level === 'critical'
                        ? 'font-medium text-destructive'
                        : 'text-warning'
                    }`}
                  >
                    {t('activity:skillDetail.charsWarningFmt', {
                      used: (charsWarning.used / (1024 * 1024)).toFixed(1),
                      limit: (charsWarning.limit / (1024 * 1024)).toFixed(0),
                    })}
                  </span>
                )}
                {draftSavedAt && (
                  <span className="text-xs text-success animate-pulse">
                    {t('activity:skillDetail.draftSaved')}
                  </span>
                )}
                {draftRestored && (
                  <span className="animate-pulse text-xs text-warning">
                    {t('activity:skillDetail.draftRestored')}
                  </span>
                )}
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                {editError && (
                  <span role="alert" className="basis-full wrap-anywhere text-xs text-destructive">
                    {editError}
                  </span>
                )}
                {draftRestored && (
                  <button
                    type="button"
                    onClick={handleDiscardDraft}
                    disabled={editSaving}
                    className="rounded-md border border-warning/35 px-2 py-1 text-[10px] text-warning transition-colors hover:bg-warning/10 pointer-coarse:min-h-11"
                  >
                    {t('activity:skillDetail.discardDraft')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={editSaving}
                  className="rounded-md border border-border/70 px-2 py-1 text-xs transition-colors hover:bg-accent pointer-coarse:min-h-11"
                >
                  {t('common:action.cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => setSplitPreview((v) => !v)}
                  aria-label={t('activity:skillDetail.splitViewTitle')}
                  aria-pressed={splitPreview}
                  title={
                    splitPreview
                      ? t('activity:skillDetail.hidePreviewTitle')
                      : t('activity:skillDetail.splitViewTitle')
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors pointer-coarse:min-h-11 ${
                    splitPreview
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border/70 text-muted-foreground hover:bg-accent'
                  }`}
                >
                  <PanelRight className="size-3" />
                  {t('activity:skillDetail.splitViewTitle')}
                </button>
                <button
                  type="button"
                  onClick={handleSaveEdit}
                  disabled={editSaving || !editContent.trim()}
                  className="rounded-md bg-primary px-3 py-1 text-xs text-primary-foreground shadow-sm shadow-primary/15 transition-colors hover:bg-primary/90 disabled:opacity-50 pointer-coarse:min-h-11"
                >
                  {editSaving ? (
                    <Loader2 className="h-3 w-3 animate-spin inline" />
                  ) : (
                    t('common:action.save')
                  )}
                </button>
              </div>
            </div>

            <div className="flex min-h-0 min-w-0 flex-1 flex-col md:flex-row">
              <div className="flex min-h-64 min-w-0 flex-1 flex-col overflow-auto md:min-h-0">
                <Suspense fallback={null}>
                  <TextareaCodeEditor
                    ref={focusEditor}
                    value={editContent}
                    readOnly={editSaving}
                    onChange={(e) => setEditContent(e.target.value ?? '')}
                    language="markdown"
                    className="flex-1"
                    style={{
                      fontSize: scaledPx(12),
                      fontFamily: 'var(--font-editor)',
                      backgroundColor: 'transparent',
                      minHeight: 0,
                    }}
                    aria-label={t('activity:skillDetail.contentPlaceholder')}
                    placeholder={t('activity:skillDetail.contentPlaceholder')}
                  />
                </Suspense>
              </div>
              {splitPreview && (
                <div className="prose prose-sm min-w-0 max-w-none border-t border-border/70 bg-background/45 p-4 wrap-anywhere md:min-h-0 md:flex-1 md:overflow-y-auto md:overscroll-contain md:border-t-0 md:border-l dark:prose-invert">
                  <ReactMarkdown rehypePlugins={[rehypeHighlight]} components={markdownComponents}>
                    {editContent}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          </div>
        ) : skillContent ? (
          <div
            ref={skillScrollRef}
            className="prose prose-sm max-w-none p-5 wrap-anywhere sm:p-6 md:h-full md:min-h-0 md:overflow-y-auto md:overscroll-contain dark:prose-invert"
          >
            <ReactMarkdown rehypePlugins={[rehypeHighlight]} components={markdownComponents}>
              {skillContent.body}
            </ReactMarkdown>
          </div>
        ) : contentError ? (
          <div className="flex h-full min-h-[16rem] flex-col items-center justify-center p-8 text-center">
            <p className="mb-2 text-destructive">{t('activity:skillDetail.loadFailed')}</p>
            <p role="alert" className="max-w-full wrap-anywhere text-xs text-muted-foreground">
              {contentError}
            </p>
            <button
              type="button"
              onClick={reloadContent}
              className="mt-4 rounded-md border border-border/70 px-3 py-1.5 text-xs transition-colors hover:bg-accent pointer-coarse:min-h-11"
            >
              {t('common:action.retry')}
            </button>
          </div>
        ) : (
          <div className="flex h-full min-h-[16rem] items-center justify-center p-8 text-center text-muted-foreground">
            {t('activity:skillDetail.noContent')}
          </div>
        )}
      </div>

      {/* Uninstall confirmation modal */}
      <Dialog
        open={!!uninstallConfirmSkill}
        onOpenChange={(v) => {
          if (!v && !uninstalling) setUninstallConfirmSkill(null);
        }}
      >
        <DialogContent
          className="flex max-h-[calc(100dvh-2rem)] w-[380px] max-w-[90vw] flex-col gap-0 overflow-hidden p-0"
          showCloseButton={false}
        >
          <DialogHeader className="flex shrink-0 items-center justify-between border-b border-border/70 p-4 sm:flex-row sm:justify-between sm:space-y-0">
            <div className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-destructive" />
              <DialogTitle className="font-semibold text-sm">
                {t('activity:skillDetail.uninstallSkillHeading')}
              </DialogTitle>
            </div>
            <button
              type="button"
              onClick={() => setUninstallConfirmSkill(null)}
              disabled={uninstalling}
              aria-label={t('common:action.close')}
              className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-4">
            <p className="text-sm">
              {uninstallConfirmSkill &&
                t('activity:skillDetail.uninstallConfirm', { name: uninstallConfirmSkill.name })}
            </p>
            <p className="text-xs text-muted-foreground">
              {uninstallConfirmSkill &&
                t('activity:skillDetail.uninstallRemovePath', {
                  path: uninstallConfirmSkill.path,
                })}
            </p>
            {editError && (
              <p role="alert" className="wrap-anywhere text-sm text-destructive">
                {editError}
              </p>
            )}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-border/70 bg-muted/20 p-4">
            <button
              type="button"
              onClick={() => setUninstallConfirmSkill(null)}
              disabled={uninstalling}
              className="rounded-md border border-border/70 px-3 py-1.5 text-xs transition-colors hover:bg-accent disabled:opacity-50"
            >
              {t('common:action.cancel')}
            </button>
            <button
              type="button"
              onClick={() => uninstallConfirmSkill && handleUninstallSkill(uninstallConfirmSkill)}
              disabled={uninstalling}
              className="flex items-center gap-1.5 rounded-md bg-destructive px-3 py-1.5 text-xs text-destructive-foreground transition-colors hover:bg-destructive/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uninstalling && <Loader2 className="h-3 w-3 animate-spin" />}
              {t('activity:skillDetail.uninstallAction')}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
