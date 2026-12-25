import { GitMerge } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';

/** `goal.reviewed`: what a finished Goal changed, or why it cannot be read. */
export interface GoalReviewedReply {
  goalId: string;
  ok: boolean;
  reason?: string | undefined;
  /** Whether this server takes the merge; otherwise only the terminal does. */
  canMerge?: boolean | undefined;
  review?:
    | {
        branch: string;
        base: string;
        branchSha: string;
        baseSha: string;
        baseAhead: number;
        commits: string[];
        files: Array<{ path: string; insertions: number; deletions: number }>;
        blockers: string[];
        unchecked?: string | undefined;
      }
    | undefined;
}

/** `goal.merged`: the outcome of a merge. */
export interface GoalMergedReply {
  goalId: string;
  ok: boolean;
  sha?: string | null | undefined;
  base?: string | undefined;
  note?: string | undefined;
  reason?: string | undefined;
  conflictFiles?: string[] | undefined;
  /** The combined result gave no verdict; the person may merge it anyway. */
  unchecked?: boolean | undefined;
}

const MAX_FILES = 200;

/**
 * Review a finished Goal and squash it into its base branch. The merge names
 * the two tips shown here, so it cannot take work that nobody looked at.
 * Give it `key={goalId}`; replies to earlier requests are ignored.
 */
export function GoalDelivery({
  goalId,
  reviewed,
  merged,
  send,
  className,
}: {
  goalId: string;
  /** The latest replies, of whichever Goal. */
  reviewed: GoalReviewedReply | undefined;
  merged: GoalMergedReply | undefined;
  send: (type: 'goal.review' | 'goal.merge', payload: Record<string, unknown>) => void;
  className?: string | undefined;
}): React.ReactElement {
  const { t } = useAppTranslation();
  const [waiting, setWaiting] = useState<'review' | 'merge' | null>(null);
  const [shown, setShown] = useState<GoalReviewedReply>();
  const [outcome, setOutcome] = useState<GoalMergedReply>();
  const seen = useRef<{ reviewed: unknown; merged: unknown }>({ reviewed, merged });

  useEffect(() => {
    if (reviewed === seen.current.reviewed) return;
    seen.current.reviewed = reviewed;
    if (reviewed?.goalId !== goalId) return;
    setShown(reviewed);
    setWaiting((now) => (now === 'review' ? null : now));
  }, [reviewed, goalId]);
  useEffect(() => {
    if (merged === seen.current.merged) return;
    seen.current.merged = merged;
    if (merged?.goalId !== goalId) return;
    setOutcome(merged);
    setWaiting(null);
  }, [merged, goalId]);

  const review = shown?.review;
  const done = outcome?.ok === true;
  const mergeable = !done && review?.blockers.length === 0;
  const canMerge = mergeable && shown?.canMerge === true;
  const unchecked = outcome?.unchecked ? outcome.reason : review?.unchecked;
  const btn =
    'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50';
  const openReview = () => {
    setOutcome(undefined);
    setShown(undefined);
    setWaiting('review');
    send('goal.review', { goalId });
  };
  const merge = () => {
    if (!review) return;
    setOutcome(undefined);
    setWaiting('merge');
    send('goal.merge', {
      goalId,
      branchSha: review.branchSha,
      baseSha: review.baseSha,
      ...(unchecked ? { allowUnchecked: true } : {}),
    });
  };

  return (
    <section
      aria-label={t('activity:goalDelivery.open')}
      className={cn('min-w-0 text-xs text-foreground', className)}
    >
      {!review && (
        <button type="button" className={btn} disabled={waiting !== null} onClick={openReview}>
          <GitMerge size={13} /> {t('activity:goalDelivery.open')}
        </button>
      )}
      {waiting === 'review' && <p role="status">{t('activity:goalDelivery.reading')}</p>}
      {shown && !shown.ok && (
        <p role="alert" className="mt-1 [overflow-wrap:anywhere] text-destructive">
          {shown.reason}
        </p>
      )}
      {review && (
        <div className="rounded-md border border-primary/35 bg-primary/5 p-2.5">
          <div className="font-semibold [overflow-wrap:anywhere]">
            {review.branch} → {review.base}
          </div>
          <p className="mt-1">
            {t('activity:goalDelivery.summary', {
              files: review.files.length,
              commits: review.commits.length,
              insertions: review.files.reduce((sum, file) => sum + file.insertions, 0),
              deletions: review.files.reduce((sum, file) => sum + file.deletions, 0),
            })}
          </p>
          {review.files.length > 0 && (
            <ul className="mt-1 max-h-40 overflow-y-auto font-mono text-[11px]">
              {review.files.slice(0, MAX_FILES).map((file) => (
                <li key={file.path} className="[overflow-wrap:anywhere]">
                  {file.path} <span className="text-success">+{file.insertions}</span>{' '}
                  <span className="text-destructive">−{file.deletions}</span>
                </li>
              ))}
              {review.files.length > MAX_FILES && <li>+{review.files.length - MAX_FILES} …</li>}
            </ul>
          )}
          {review.baseAhead > 0 && !done && (
            <p className="mt-1">
              {t('activity:goalDelivery.ahead', { base: review.base, commits: review.baseAhead })}
            </p>
          )}
          {!done &&
            review.blockers.map((blocker) => (
              <p key={blocker} className="mt-1 [overflow-wrap:anywhere] text-warning">
                {blocker}
              </p>
            ))}
          {outcome && !outcome.ok && (
            <div role="alert" className="mt-1 [overflow-wrap:anywhere] text-destructive">
              <p className="max-h-40 overflow-y-auto whitespace-pre-wrap">
                {t('activity:goalDelivery.notMerged')} {outcome.reason}
              </p>
              {outcome.conflictFiles?.map((file) => (
                <p key={file} className="font-mono text-[11px]">
                  {file}
                </p>
              ))}
            </div>
          )}
          {done && (
            <p role="status" className="mt-1 text-success">
              {t('activity:goalDelivery.merged', { base: outcome.base ?? review.base })}{' '}
              {outcome.sha && <code>{outcome.sha.slice(0, 10)}</code>} {outcome.note}
            </p>
          )}
          {mergeable && (
            <p className="mt-1 text-muted-foreground">
              {unchecked && !outcome?.unchecked
                ? `${t('activity:goalDelivery.unchecked')} ${unchecked}`
                : !unchecked && t('activity:goalDelivery.checkFirst')}
            </p>
          )}
          {mergeable && !canMerge && (
            <p className="mt-1">
              {t('activity:goalDelivery.terminal')} <code>/goal merge {goalId}</code>
            </p>
          )}
          {waiting === 'merge' && (
            <p role="status" className="mt-1">
              {t('activity:goalDelivery.merging')}
            </p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {canMerge && (
              <button
                type="button"
                className={cn(btn, unchecked ? 'text-warning' : 'text-success')}
                disabled={waiting !== null}
                onClick={merge}
              >
                <GitMerge size={13} />
                {t(
                  unchecked
                    ? 'activity:goalDelivery.mergeUnchecked'
                    : 'activity:goalDelivery.merge',
                )}
              </button>
            )}
            {!done && waiting !== 'review' && (
              <button type="button" className={btn} onClick={openReview}>
                {t('activity:goalDelivery.again')}
              </button>
            )}
            {waiting === null && (
              <button type="button" className={btn} onClick={() => setShown(undefined)}>
                {t('common:action.close')}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
