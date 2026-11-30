import { FolderGit2, RefreshCw, X } from 'lucide-react';
import { toErrorMessage } from '@wrongstack/core/utils/error';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { Button } from '../ui/button';
import { HueChip } from '../ui/hue-chip';
import { AdrDocsImport } from './AdrDocsImport';
import type { AdrClient } from './adr-model';

type DocsAction = 'create' | 'update' | 'unchanged' | 'blocked';

/** The engine's answer to `docs-preview-json` / `docs-write-json`. */
export interface AdrDocsPlan {
  dir: string;
  files: { path: string; id?: string; action: DocsAction; reason?: string }[];
  unknown: string[];
}

const TONE: Record<Exclude<DocsAction, 'unchanged'>, 'success' | 'info' | 'warning'> = {
  create: 'success',
  update: 'info',
  blocked: 'warning',
};

/** Folder names the engine accepts are short project paths; this keeps a stray paste readable. */
const DIR_MAX = 200;
/** The engine's default folder, checked as soon as the panel opens. */
const DEFAULT_DIR = 'docs/adr';

/**
 * Writes the register into the repository as Markdown, one file per reviewed decision plus an
 * index, so decisions can be read and discussed in pull requests. It always shows what would
 * change first; only files written this way before are updated, hand-written files are left
 * alone and nothing is deleted. The files are a copy: editing one never changes a decision.
 */
export function AdrDocsPanel({
  client,
  onClose,
  onWritten,
  onImported,
}: {
  client: AdrClient;
  onClose: () => void;
  onWritten: (message: string) => void;
  /** Hand-written ADRs were proposed: the register has new pending records. */
  onImported: (message: string) => void;
}) {
  const { t } = useAppTranslation();
  const [dir, setDir] = useState(DEFAULT_DIR);
  const [plan, setPlan] = useState<AdrDocsPlan | null>(null);
  // Each fresh look at the folder also re-reads its hand-written files.
  const [looks, setLooks] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sequence = useRef(0);

  const preview = useCallback(
    async (folder: string) => {
      const seq = ++sequence.current;
      setBusy(true);
      setError('');
      try {
        const next = JSON.parse(
          await client.run(`docs-preview-json ${folder.trim()}`),
        ) as AdrDocsPlan;
        if (seq === sequence.current) {
          setPlan(next);
          setLooks((count) => count + 1);
        }
      } catch (err) {
        if (seq === sequence.current) {
          setPlan(null);
          setError(toErrorMessage(err));
        }
      } finally {
        if (seq === sequence.current) setBusy(false);
      }
    },
    [client],
  );

  useEffect(() => {
    void preview(DEFAULT_DIR);
    return () => {
      sequence.current++;
    };
  }, [preview]);

  const pending = plan?.files.filter((f) => f.action === 'create' || f.action === 'update') ?? [];
  const write = async () => {
    if (!plan) return;
    const seq = ++sequence.current;
    setBusy(true);
    setError('');
    try {
      const done = JSON.parse(await client.run(`docs-write-json ${plan.dir}`)) as AdrDocsPlan;
      if (seq !== sequence.current) return;
      setPlan(done);
      const count = done.files.filter((f) => f.action === 'create' || f.action === 'update').length;
      onWritten(t('activity:adr.docs.written', { count, dir: done.dir }));
      // Show the folder as it now is: what was written reads as unchanged.
      void preview(done.dir);
    } catch (err) {
      if (seq === sequence.current) setError(toErrorMessage(err));
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  };

  return (
    <section
      className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm"
      aria-label={t('activity:adr.docs.title')}
    >
      <header className="flex items-start gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <FolderGit2 className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">{t('activity:adr.docs.title')}</h3>
          <p className="text-xs text-muted-foreground">{t('activity:adr.docs.description')}</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t('activity:adr.docs.close')}
          onClick={onClose}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
      </header>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void preview(dir);
        }}
      >
        <label className="block min-w-[200px] flex-1 space-y-1.5 text-xs font-medium">
          <span>{t('activity:adr.docs.dir')}</span>
          <input
            className="w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={dir}
            maxLength={DIR_MAX}
            disabled={busy}
            onChange={(event) => setDir(event.target.value)}
          />
        </label>
        <Button type="submit" variant="outline" size="sm" disabled={busy}>
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {t('activity:adr.docs.preview')}
        </Button>
      </form>

      {error && (
        <p
          role="alert"
          className="break-words rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {busy && !plan && (
        <p role="status" className="text-xs">
          {t('activity:adr.docs.loading')}
        </p>
      )}

      {plan && (
        <div className="space-y-3">
          <ul className="divide-y divide-border/70 rounded-xl border border-border/70">
            {plan.files.map((file) => (
              <li key={file.path} className="flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
                {file.action === 'unchanged' ? (
                  <span className="rounded bg-muted/60 px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                    {t('activity:adr.docs.actions.unchanged')}
                  </span>
                ) : (
                  <HueChip tone={TONE[file.action]} className="text-[11px]">
                    {t(`activity:adr.docs.actions.${file.action}`)}
                  </HueChip>
                )}
                <span className="min-w-0 flex-1 break-all font-mono">{file.path}</span>
                {file.reason && (
                  <span className="basis-full text-muted-foreground">{file.reason}</span>
                )}
              </li>
            ))}
          </ul>
          {plan.unknown.length > 0 && (
            <div className="rounded-xl border border-dashed border-border p-3 text-xs">
              <p className="font-medium">{t('activity:adr.docs.unknown')}</p>
              <ul className="mt-1.5 space-y-0.5 font-mono text-muted-foreground">
                {plan.unknown.map((file) => (
                  <li key={file} className="break-all">
                    {file}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            {pending.length === 0 && (
              <p role="status" className="mr-auto text-xs text-muted-foreground">
                {t('activity:adr.docs.upToDate')}
              </p>
            )}
            <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onClose}>
              {t('activity:adr.cancel')}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || pending.length === 0}
              onClick={() => void write()}
            >
              {t('activity:adr.docs.write', { count: pending.length })}
            </Button>
          </footer>
          <AdrDocsImport key={looks} client={client} dir={plan.dir} onImported={onImported} />
        </div>
      )}
    </section>
  );
}
