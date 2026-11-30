import { FileInput } from 'lucide-react';
import { toErrorMessage } from '@wrongstack/core/utils/error';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { HueChip } from '../ui/hue-chip';
import type { AdrClient } from './adr-model';

type ImportAction = 'import' | 'imported' | 'skipped' | 'proposed' | 'failed';

/** The engine's answer to `docs-import-preview-json` / `docs-import-json`. */
export interface AdrDocsImportPlan {
  dir: string;
  files: {
    path: string;
    action: ImportAction;
    reason?: string;
    title?: string;
    documentedStatus?: string;
    id?: string;
    dropped: string[];
    truncated: string[];
  }[];
}

const TONE: Record<ImportAction, 'success' | 'info' | 'warning' | 'destructive'> = {
  import: 'success',
  imported: 'info',
  proposed: 'info',
  skipped: 'warning',
  failed: 'destructive',
};

/**
 * The hand-written ADR files in the docs folder, offered as proposals. Nothing is accepted: each
 * becomes a pending proposal for a person to review, a file is imported once, and what the file
 * says its status is stays a note. Sections with no matching field, and fields shortened to keep
 * every request small, are listed so nothing is lost silently.
 */
export function AdrDocsImport({
  client,
  dir,
  onImported,
}: {
  client: AdrClient;
  /** The folder as the export resolved it. */
  dir: string;
  onImported: (message: string) => void;
}) {
  const { t } = useAppTranslation();
  const [plan, setPlan] = useState<AdrDocsImportPlan | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);

  const run = useCallback(
    async (args: string) => {
      const seq = ++sequence.current;
      setBusy(true);
      setError('');
      try {
        const next = JSON.parse(await client.run(args)) as AdrDocsImportPlan;
        if (seq === sequence.current) setPlan(next);
        return seq === sequence.current ? next : null;
      } catch (err) {
        if (seq === sequence.current) setError(toErrorMessage(err));
        return null;
      } finally {
        if (seq === sequence.current) setBusy(false);
      }
    },
    [client],
  );

  useEffect(() => {
    void run(`docs-import-preview-json ${dir}`);
    return () => {
      sequence.current++;
    };
  }, [run, dir]);

  const ready = plan?.files.filter((file) => file.action === 'import') ?? [];
  if (!plan && !error) return null;
  return (
    <section
      className="space-y-3 border-t border-border pt-4"
      aria-label={t('activity:adr.docs.import.title')}
    >
      <header className="flex items-start gap-2">
        <FileInput className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h4 className="text-sm font-semibold">{t('activity:adr.docs.import.title')}</h4>
          <p className="text-xs text-muted-foreground">
            {t('activity:adr.docs.import.description')}
          </p>
        </div>
      </header>
      {error && (
        <p role="alert" className="break-words text-sm text-destructive">
          {error}
        </p>
      )}
      {plan && plan.files.length === 0 && (
        <p className="text-xs text-muted-foreground">{t('activity:adr.docs.import.none')}</p>
      )}
      {plan && plan.files.length > 0 && (
        <ul className="divide-y divide-border/70 rounded-xl border border-border/70">
          {plan.files.map((file) => (
            <li key={file.path} className="space-y-1 px-3 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <HueChip tone={TONE[file.action]} className="text-[11px]">
                  {t(`activity:adr.docs.import.actions.${file.action}`)}
                </HueChip>
                <span className="min-w-0 flex-1 font-medium">{file.title || file.path}</span>
              </div>
              <p className="break-all font-mono text-[11px] text-muted-foreground">{file.path}</p>
              {file.documentedStatus && (
                <p className="text-muted-foreground">
                  {t('activity:adr.docs.import.fileSays', { status: file.documentedStatus })}
                </p>
              )}
              {file.dropped.length > 0 && (
                <p className="text-muted-foreground">
                  {t('activity:adr.docs.import.dropped', { sections: file.dropped.join(', ') })}
                </p>
              )}
              {file.truncated.length > 0 && (
                <p className="text-muted-foreground">
                  {t('activity:adr.docs.import.shortened', { fields: file.truncated.join(', ') })}
                </p>
              )}
              {file.reason && <p className="text-muted-foreground">{file.reason}</p>}
            </li>
          ))}
        </ul>
      )}
      {ready.length > 0 && (
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(`docs-import-json ${dir}`).then((done) => {
                if (!done) return;
                const count = done.files.filter((file) => file.action === 'proposed').length;
                onImported(t('activity:adr.docs.import.proposed', { count }));
              })
            }
          >
            {t('activity:adr.docs.import.propose', { count: ready.length })}
          </Button>
        </div>
      )}
    </section>
  );
}
