import { Check, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';

/** The engine keeps at most this much of a note. */
export const SDD_REVIEW_NOTE_MAX = 4_000;

/** Accept a task that no check could judge, or send it back with a note. */
export function SddTaskReview({
  reason,
  merged,
  onAccept,
  onSendBack,
  className,
}: {
  reason?: string | undefined;
  /** Say what happens to code that is already on the base branch. */
  merged?: boolean | undefined;
  onAccept: () => void;
  onSendBack: (note: string | undefined) => void;
  className?: string | undefined;
}): React.ReactElement {
  const { t } = useAppTranslation();
  const [note, setNote] = useState<string | null>(null);
  const btn =
    'inline-flex flex-1 items-center justify-center gap-1 rounded-md border py-1.5 text-xs font-medium hover:bg-muted';
  return (
    <section
      aria-label={t('activity:sddReview.title')}
      className={cn('min-w-0 rounded-md border border-primary/35 bg-primary/5 p-2.5', className)}
    >
      <div className="text-xs font-semibold text-foreground">{t('activity:sddReview.title')}</div>
      {reason && (
        <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere] text-[11px] text-foreground">
          {reason}
        </p>
      )}
      {merged && (
        <p className="mt-1 text-[11px] text-muted-foreground">{t('activity:sddReview.merged')}</p>
      )}
      {note !== null && (
        <textarea
          rows={3}
          value={note}
          maxLength={SDD_REVIEW_NOTE_MAX}
          onChange={(event) => setNote(event.target.value)}
          aria-label={t('activity:sddReview.noteLabel')}
          placeholder={t('activity:sddReview.noteLabel')}
          className="mt-2 w-full resize-y rounded-md border bg-background px-2 py-1.5 text-xs outline-none focus:border-primary"
        />
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        {note === null ? (
          <>
            <button type="button" className={cn(btn, 'text-success')} onClick={onAccept}>
              <Check size={13} /> {t('activity:sddReview.accept')}
            </button>
            <button type="button" className={btn} onClick={() => setNote('')}>
              <Undo2 size={13} /> {t('activity:sddReview.sendBack')}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={btn}
              onClick={() => {
                onSendBack(note.trim() || undefined);
                setNote(null);
              }}
            >
              <Undo2 size={13} /> {t('activity:sddReview.sendBack')}
            </button>
            <button type="button" className={btn} onClick={() => setNote(null)}>
              {t('common:action.cancel')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
