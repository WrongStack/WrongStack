/**
 * ChangesView — the main-pane diff surface for the Changes (source-control)
 * activity. The file list lives in the SidePanel (ChangesPanel); selecting a
 * row populates the git-changes store, and this view renders the resolved
 * before/after content — as a unified diff that takes line review comments
 * (ReviewDiff), or Monaco side-by-side in edit mode. The review tray sends
 * the collected comments to the chat composer as one message.
 */

import {
  Columns2,
  FileDiff,
  Loader2,
  MessageSquareText,
  Minus,
  Plus,
  RefreshCw,
  Rows3,
  Undo2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { HueChip } from '@/components/ui/hue-chip';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { getWSClient } from '@/lib/ws-client';
import { useConfigStore, useGitChangesStore, useSessionStore } from '@/stores';
import { confirmModal } from './ConfirmModal';
import { ImageDiffView } from './ImageDiffView';
import { MonacoDiffView } from './MonacoDiffView';
import { ReviewDiff } from './review/ReviewDiff';
import { ReviewTray, useScopedReviewComments } from './review/ReviewTray';
import { EmptyState } from './ui/empty-state';

/** How long the diff spinner may run before flipping to an error + retry. */
const DIFF_TIMEOUT_MS = 10_000;

export function ChangesView({ className }: { className?: string }) {
  const { t } = useAppTranslation();
  const { stageGit, unstageGit, discardGit } = useWebSocket();
  const selectedPath = useGitChangesStore((s) => s.selectedPath);
  const files = useGitChangesStore((s) => s.files);
  const diff = useGitChangesStore((s) => s.diff);
  const loadingDiff = useGitChangesStore((s) => s.loadingDiff);
  const currentFile = files.find((f) => f.path === selectedPath);

  // Unified = lightweight read-only LCS diff; Edit = Monaco side-by-side with
  // an editable working-tree pane that can be applied back to disk.
  const [mode, setMode] = useState<'unified' | 'edit'>('unified');

  // Review comments are project-scoped: the diff belongs to the repository.
  const reviewScope = useSessionStore((s) => s.projectRoot) ?? '';
  const reviewComments = useScopedReviewComments(reviewScope);
  const [reviewOpen, setReviewOpen] = useState(false);
  const openFile = (path: string) => {
    useGitChangesStore.getState().select(path);
    getWSClient(useConfigStore.getState().wsUrl).getGitDiff?.(path);
    setMode('unified');
  };
  const tray = <ReviewTray scope={reviewScope} onOpenFile={openFile} />;

  // A dropped/never-answered git.diff reply used to spin forever — flip to a
  // retry card instead once the request has clearly gone missing.
  const [timedOut, setTimedOut] = useState(false);
  const waiting = !!selectedPath && (loadingDiff || !diff);
  useEffect(() => {
    setTimedOut(false);
    if (!waiting) return;
    const id = setTimeout(() => setTimedOut(true), DIFF_TIMEOUT_MS);
    return () => clearTimeout(id);
  }, [waiting, selectedPath]);

  const retryDiff = () => {
    if (!selectedPath) return;
    setTimedOut(false);
    useGitChangesStore.getState().setDiffLoading(true);
    getWSClient(useConfigStore.getState().wsUrl).getGitDiff?.(selectedPath);
  };

  if (!selectedPath) {
    const empty = (
      <EmptyState
        icon={<FileDiff className="h-6 w-6" />}
        title={t('activity:changesView.sourceChanges')}
        description={t('activity:changes.selectPrompt')}
        className={reviewComments.length > 0 ? 'min-h-0 flex-1' : className}
      />
    );
    // Pending comments stay reachable (and sendable) with no file open.
    if (reviewComments.length === 0) return empty;
    return (
      <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden', className)}>
        {empty}
        {tray}
      </div>
    );
  }

  const canEdit = diff && !diff.error && !diff.binary && !diff.tooLarge;

  return (
    <div
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[hsl(var(--surface-2)/0.45)] p-3',
        className,
      )}
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border/70 bg-card/75 shadow-sm">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
          <div className="min-w-0 flex max-w-full flex-1 basis-48 items-center gap-2">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase text-muted-foreground">
                {t('activity:changesView.sourceControl')}
              </div>
              <div
                className="max-h-20 overflow-y-auto wrap-anywhere font-mono text-xs text-foreground"
                title={selectedPath}
              >
                {selectedPath}
              </div>
            </div>
            {currentFile?.staged && (
              <HueChip tone="primary" className="shrink-0 px-1.5 py-0.5 text-[10px] uppercase">
                Staged
              </HueChip>
            )}
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setReviewOpen((open) => !open)}
              aria-pressed={reviewOpen}
              title={t('activity:review.trayTitle')}
              className={cn(
                'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors',
                reviewOpen
                  ? 'border-primary/40 bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground hover:bg-muted',
              )}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              {t('activity:review.trayButton', { count: reviewComments.length })}
            </button>
            {/* Git staging actions */}
            <div className="flex items-center gap-1 border-r border-border/70 pr-2">
              {currentFile?.staged ? (
                <button
                  type="button"
                  onClick={() => unstageGit?.(selectedPath)}
                  title={t('activity:changes.unstageTitle')}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                >
                  <Minus className="h-3.5 w-3.5" /> Unstage
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => stageGit?.(selectedPath)}
                    title={t('activity:changes.stageTitle')}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" /> Stage
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!selectedPath) return;
                      const ok = await confirmModal({
                        title: t('activity:changes.confirmDiscardTitle', {
                          path: selectedPath,
                          defaultValue: `Discard changes in ${selectedPath}?`,
                        }),
                        message: t('activity:changes.confirmDiscardMsg', {
                          defaultValue: 'This cannot be undone.',
                        }),
                        confirmLabel: t('common:action.discard', { defaultValue: 'Discard' }),
                        danger: true,
                      });
                      if (ok) {
                        discardGit?.(selectedPath);
                      }
                    }}
                    title={t('activity:changes.discardTitle')}
                    className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
                  >
                    <Undo2 className="h-3.5 w-3.5" /> Discard
                  </button>
                </>
              )}
            </div>

            {canEdit && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  aria-pressed={mode === 'unified'}
                  onClick={() => setMode('unified')}
                  title={t('activity:changes.unifiedTitle')}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors',
                    mode === 'unified'
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  <Rows3 className="h-3.5 w-3.5" /> {t('activity:changes.unified')}
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'edit'}
                  onClick={() => setMode('edit')}
                  title={t('activity:changes.editTitle')}
                  className={cn(
                    'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs transition-colors',
                    mode === 'edit'
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border text-muted-foreground hover:bg-muted',
                  )}
                >
                  <Columns2 className="h-3.5 w-3.5" /> {t('activity:changes.edit')}
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {loadingDiff || !diff ? (
            timedOut ? (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
                <p className="text-sm text-muted-foreground">{t('activity:changes.diffTimeout')}</p>
                <button
                  type="button"
                  onClick={retryDiff}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {t('common:action.retry')}
                </button>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> {t('activity:changes.loadingDiff')}
              </div>
            )
          ) : diff.error ? (
            <div className="flex min-h-0 flex-1 overflow-y-auto p-4">
              <p
                role="alert"
                className="m-auto w-full max-w-prose wrap-anywhere text-center text-sm text-destructive"
              >
                {diff.error}
              </p>
            </div>
          ) : diff.image ? (
            <ImageDiffView key={diff.path} image={diff.image} path={diff.path} />
          ) : diff.binary ? (
            <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
              {t('activity:changes.binary')}
            </div>
          ) : diff.tooLarge ? (
            <div className="flex min-h-0 flex-1 items-center justify-center text-sm text-muted-foreground">
              {t('activity:changes.tooLarge')}
            </div>
          ) : mode === 'edit' ? (
            <MonacoDiffView
              key={diff.path}
              path={diff.path}
              oldText={diff.oldText ?? ''}
              newText={diff.newText ?? ''}
            />
          ) : (
            <ReviewDiff
              key={diff.path}
              path={diff.path}
              scope={reviewScope}
              oldText={diff.oldText}
              newText={diff.newText}
            />
          )}
        </div>
        {reviewOpen && tray}
      </div>
    </div>
  );
}
