import { ItemEditDoc, PROFILE_FIELDS } from '@wrongstack/loom/edit';
import type {
  LoomBundleView,
  LoomHistoryView,
  LoomItemKind,
  LoomResultView,
} from '@wrongstack/webui-protocol';
import { Copy, Download, History, Pencil, Save, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSurfaceHost } from '../host';
import { displayLocale, useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { LoomDiff } from './LoomDiff';
import { CodeText, type EditorOpen } from './LoomEditor';
import { useItemDraft } from './loom-draft';
import { FieldEditor, getPath, INPUT_CLASS } from './loom-fields';
import { requestLoom, useLoomReply, useLoomStore } from './loom-store';

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/** Offers a text as a file download (bundles). */
function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}

/** The outcome of a library write, as a line under the toolbar. */
function useResult(token: string | null): { ok: boolean; message: string } | null {
  const reply = useLoomReply(token);
  if (!reply) return null;
  if (reply.type === 'loom.error') {
    return { ok: false, message: (reply.payload as { message: string }).message };
  }
  const r = reply.payload as LoomResultView;
  return { ok: r.ok, message: r.message };
}

interface Props {
  kind: LoomItemKind;
  /** `tier:id`. */
  itemRef: string;
  available: boolean;
  onClose(): void;
  /** Open another item, or a pipeline in the editor. */
  onOpen(next: { kind: LoomItemKind; ref: string } | { edit: EditorOpen }): void;
}

/**
 * One library item: edit a profile in a form or a prompt as text, see its
 * saved revisions with a diff and restore one, duplicate, delete, export.
 */
export function LoomItemPane({ kind, itemRef, available, onClose, onOpen }: Props) {
  const { t } = useAppTranslation('activity');
  const host = useSurfaceHost();
  const catalog = useLoomStore((s) => s.catalog);
  const library = useLoomStore((s) => s.state?.library ?? []);
  const draft = useItemDraft(kind, { ref: itemRef });
  const [copyId, setCopyId] = useState('');
  const [writeToken, setWriteToken] = useState<string | null>(null);
  const [historyToken, setHistoryToken] = useState<string | null>(null);
  const [exportToken, setExportToken] = useState<string | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const result = useResult(writeToken);
  const historyReply = useLoomReply(historyToken);
  const history =
    historyReply?.type === 'loom.history' ? (historyReply.payload as LoomHistoryView) : null;
  const exportReply = useLoomReply(exportToken);

  useEffect(() => {
    if (!catalog && available && kind === 'profile') requestLoom('loom.catalog.get');
  }, [catalog, available, kind]);

  useEffect(() => {
    if (exportReply?.type !== 'loom.bundle') return;
    const bundle = exportReply.payload as LoomBundleView;
    download(`${draft.id || 'pipeline'}.loom.json`, bundle.json);
    setExportToken(null);
  }, [exportReply, draft.id]);

  const lastAction = (() => {
    const reply = writeToken ? useLoomStore.getState().replies[writeToken] : undefined;
    return reply?.type === 'loom.result' ? (reply.payload as LoomResultView).action : null;
  })();
  // A deleted item closes; a restored one is read again.
  useEffect(() => {
    if (!result?.ok) return;
    if (lastAction === 'delete') onClose();
    if (lastAction === 'restore') draft.reload();
  }, [result?.ok, lastAction]);

  // After a write the item may have moved on: reload its revisions.
  useEffect(() => {
    if (result?.ok && historyToken && draft.tier !== 'bundled') {
      setHistoryToken(requestLoom('loom.item.history', { kind, tier: draft.tier, id: draft.id }));
    }
  }, [result?.ok]);

  const values = useMemo(() => {
    if (kind !== 'profile' || draft.text === null) return null;
    try {
      return ItemEditDoc.parse(draft.text).values();
    } catch {
      return null;
    }
  }, [kind, draft.text]);

  if (draft.loadError) {
    return <p className="p-3 text-destructive text-sm">{draft.loadError}</p>;
  }
  if (draft.text === null) {
    return <p className="p-3 text-muted-foreground text-sm">{t('loom.loading')}</p>;
  }
  const text = draft.text;
  const readOnly = !draft.editable;
  const errors = draft.issues.filter((i) => i.severity === 'error');
  const setField = (key: string, value: unknown) => {
    try {
      const doc = ItemEditDoc.parse(text);
      doc.set(key, value);
      draft.setText(doc.toString());
    } catch {
      // The YAML is broken; the text box below shows it.
    }
  };
  const remove = async () => {
    const ok = await host.confirm({
      title: t('loom.library.deleteTitle', { ref: itemRef }),
      message: t('loom.library.deleteMessage'),
      confirmLabel: t('loom.library.delete'),
      danger: true,
    });
    if (!ok || draft.tier === 'bundled') return;
    setWriteToken(
      requestLoom('loom.item.delete', { kind, tier: draft.tier, id: draft.id, expect: draft.base }),
    );
  };
  const revision = history?.revisions.find((r) => r.hash === viewing);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2" data-testid="loom-item">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold text-base">
          {itemRef}
          {draft.dirty ? <span className="ml-1 text-warning">•</span> : null}
        </h2>
        <span className="rounded bg-muted px-2 py-0.5 text-muted-foreground text-xs">
          {t(`loom.library.kind.${kind}`)}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {kind === 'pipeline' ? (
            <Button size="sm" variant="outline" onClick={() => onOpen({ edit: { ref: itemRef } })}>
              <Pencil className="h-3.5 w-3.5" />
              {t('loom.editor.edit')}
            </Button>
          ) : null}
          {!readOnly ? (
            <Button
              size="sm"
              disabled={!available || !draft.dirty || draft.saving || errors.length > 0}
              onClick={() => draft.save()}
            >
              <Save className="h-3.5 w-3.5" />
              {draft.saving ? t('loom.editor.saving') : t('loom.editor.save')}
            </Button>
          ) : null}
          <input
            className={cn(INPUT_CLASS, 'h-9 w-36 font-mono text-xs')}
            placeholder={t('loom.editor.copyId')}
            value={copyId}
            onChange={(e) => setCopyId(e.target.value.trim().toLowerCase())}
          />
          <Button
            size="sm"
            variant="outline"
            disabled={!available || !ID.test(copyId)}
            onClick={() =>
              setWriteToken(
                requestLoom('loom.item.duplicate', {
                  kind,
                  from: itemRef,
                  tier: 'user',
                  id: copyId,
                }),
              )
            }
          >
            <Copy className="h-3.5 w-3.5" />
            {t('loom.editor.duplicate')}
          </Button>
          {kind === 'pipeline' && !readOnly ? (
            <Button
              size="sm"
              variant="outline"
              disabled={!available}
              onClick={() => setExportToken(requestLoom('loom.bundle.export', { ref: itemRef }))}
            >
              <Download className="h-3.5 w-3.5" />
              {t('loom.library.export')}
            </Button>
          ) : null}
          {!readOnly ? (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setHistoryToken(
                    requestLoom('loom.item.history', { kind, tier: draft.tier, id: draft.id }),
                  )
                }
              >
                <History className="h-3.5 w-3.5" />
                {t('loom.library.history')}
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="text-destructive"
                disabled={!available}
                onClick={() => void remove()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {t('loom.library.delete')}
              </Button>
            </>
          ) : null}
          <button
            type="button"
            className="p-1 text-muted-foreground hover:text-foreground"
            aria-label={t('loom.editor.close')}
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>
      {result || draft.result ? (
        <p
          className={cn(
            'text-xs',
            (result ?? draft.result)?.ok ? 'text-success' : 'text-destructive',
          )}
        >
          {(result ?? draft.result)?.message}
          {result?.ok && copyId && ID.test(copyId) ? (
            <button
              type="button"
              className="ml-2 text-primary hover:underline"
              onClick={() => onOpen({ kind, ref: `user:${copyId}` })}
            >
              {t('loom.library.openCopy')}
            </button>
          ) : null}
        </p>
      ) : null}
      {errors.length ? (
        <ul className="rounded-md border border-destructive/40 bg-destructive/5 px-2 py-1 text-xs">
          {errors.map((e) => (
            <li key={`${e.path}:${e.message}`}>
              <span className="font-mono">{e.path}</span> {e.message}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-h-[320px] flex-col gap-2 overflow-auto">
          {kind === 'profile' && values ? (
            <fieldset
              disabled={readOnly}
              className="grid grid-cols-1 gap-3 rounded-lg border border-border/60 p-3 md:grid-cols-2"
            >
              {PROFILE_FIELDS.map((spec) => (
                <FieldEditor
                  key={spec.key}
                  spec={spec}
                  value={getPath(values, spec.key)}
                  ctx={{
                    catalog,
                    library,
                    scope: [],
                    nodes: [],
                    provider: String(values['provider'] ?? ''),
                  }}
                  onChange={(value) => setField(spec.key, value)}
                />
              ))}
            </fieldset>
          ) : null}
          <div className="min-h-[240px] flex-1">
            <CodeText
              value={text}
              onChange={(next) => draft.setText(next)}
              language={kind === 'prompt' ? 'markdown' : 'yaml'}
              readOnly={readOnly}
            />
          </div>
        </div>
        <aside className="min-h-0 overflow-auto rounded-lg border border-border/60 p-3 text-xs">
          {history ? (
            <div className="flex flex-col gap-2">
              <h3 className="font-semibold text-muted-foreground uppercase tracking-wide">
                {t('loom.library.revisions')}
              </h3>
              {history.revisions.length === 0 ? (
                <p className="text-muted-foreground">{t('loom.library.noRevisions')}</p>
              ) : null}
              {history.revisions.map((rev) => (
                <div key={`${rev.hash}:${rev.savedAt}`} className="flex items-center gap-2">
                  <button
                    type="button"
                    className={cn(
                      'flex-1 rounded px-1 py-0.5 text-left font-mono hover:bg-accent/60',
                      viewing === rev.hash && 'bg-accent',
                    )}
                    onClick={() => setViewing(viewing === rev.hash ? null : rev.hash)}
                  >
                    {rev.hash.slice(0, 8)}{' '}
                    <span className="text-muted-foreground">
                      {new Date(rev.savedAt).toLocaleString(displayLocale())}
                    </span>
                    {rev.hash === draft.base ? ` · ${t('loom.library.current')}` : ''}
                  </button>
                  {rev.hash !== draft.base ? (
                    <button
                      type="button"
                      className="text-primary hover:underline disabled:opacity-50"
                      disabled={!available}
                      onClick={() =>
                        setWriteToken(
                          requestLoom('loom.item.restore', {
                            kind,
                            tier: draft.tier,
                            id: draft.id,
                            hash: rev.hash,
                          }),
                        )
                      }
                    >
                      {t('loom.library.restore')}
                    </button>
                  ) : null}
                </div>
              ))}
              {revision ? (
                <>
                  <p className="text-muted-foreground">{t('loom.library.diffHint')}</p>
                  <LoomDiff before={revision.text} after={text} />
                </>
              ) : null}
            </div>
          ) : (
            <p className="text-muted-foreground">
              {readOnly ? t('loom.library.bundledHint') : t('loom.library.historyHint')}
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
