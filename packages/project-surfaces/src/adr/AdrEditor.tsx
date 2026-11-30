import type { ArchitectureDecision, ArchitectureDecisionContent } from '@wrongstack/core/storage';
import { FilePenLine } from 'lucide-react';
import { useId } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { AdrChecksEditor } from './AdrChecksEditor';

type TextKey = 'title' | 'context' | 'decision' | 'revisitWhen' | 'supersedes';
type ListKey = 'alternatives' | 'consequences' | 'constraints' | 'scope';

const field =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60';

/**
 * A proposal: a new one, a revision of a pending one, or a replacement for an accepted one
 * (`supersedes` set). Saving never accepts it; a person reviews it separately.
 */
export function AdrEditor({
  draft,
  editing,
  busy,
  onChange,
  onSave,
  onCancel,
}: {
  draft: ArchitectureDecisionContent;
  /** The pending proposal being revised, or null for a new proposal. */
  editing: ArchitectureDecision | null;
  busy: boolean;
  onChange: (draft: ArchitectureDecisionContent) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useAppTranslation();
  const baseId = useId();
  const text = (key: TextKey, rows: number, required = false) => (
    <div className="space-y-1.5 text-xs font-medium">
      {/* The marker sits outside the label so the field's name stays the label alone; `required` tells assistive tech. */}
      <div>
        <label htmlFor={`${baseId}-${key}`}>{t(`activity:adr.fields.${key}`)}</label>
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </div>
      <textarea
        id={`${baseId}-${key}`}
        className={`${field} ${key === 'supersedes' ? 'font-mono' : ''}`}
        required={required}
        disabled={busy}
        rows={rows}
        value={draft[key] ?? ''}
        onChange={(event) => {
          const value = event.target.value;
          onChange({ ...draft, [key]: key === 'supersedes' ? value || undefined : value });
        }}
      />
    </div>
  );
  const list = (key: ListKey) => (
    <label className="block space-y-1.5 text-xs font-medium">
      <span>{t(`activity:adr.fields.${key}`)}</span>
      <textarea
        className={`${field} ${key === 'scope' ? 'font-mono' : ''}`}
        disabled={busy}
        rows={3}
        value={draft[key].join('\n')}
        onChange={(event) => onChange({ ...draft, [key]: event.target.value.split('\n') })}
      />
    </label>
  );
  return (
    <form
      className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}
    >
      <header className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <FilePenLine className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">
            {t(editing ? 'activity:adr.edit' : 'activity:adr.new')}
          </h3>
          <p className="text-xs text-muted-foreground">{t('activity:adr.notVerification')}</p>
        </div>
      </header>
      {text('title', 1, true)}
      <div className="grid gap-4 @xl:grid-cols-2">
        {text('context', 5, true)}
        {text('decision', 5, true)}
      </div>
      <div className="grid gap-4 @2xl:grid-cols-3">
        {list('alternatives')}
        {list('consequences')}
        {list('constraints')}
      </div>
      <div className="grid gap-4 @xl:grid-cols-2">
        {list('scope')}
        {text('revisitWhen', 3)}
      </div>
      {text('supersedes', 1)}
      <AdrChecksEditor
        checks={draft.checks ?? []}
        disabled={busy}
        onChange={(checks) => onChange({ ...draft, checks })}
      />
      <p className="text-xs text-muted-foreground">{t('activity:adr.linesHint')}</p>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
          {t('activity:adr.cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={busy}>
          {t('activity:adr.saveProposal')}
        </Button>
      </footer>
    </form>
  );
}
