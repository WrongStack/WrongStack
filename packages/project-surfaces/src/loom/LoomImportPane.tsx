import type {
  LoomBundlePlanView,
  LoomResultView,
  LoomWritableTier,
} from '@wrongstack/webui-protocol';
import { Upload, X } from 'lucide-react';
import { useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { LoomDiff } from './LoomDiff';
import { requestLoom, useLoomReply } from './loom-store';

/**
 * Import a bundle (`.loom.json`): pick the file and a library, review every
 * item it writes (with a diff of what it replaces) and what it can do, then
 * import exactly the bundle that was reviewed.
 */
export function LoomImportPane({ available, onClose }: { available: boolean; onClose(): void }) {
  const { t } = useAppTranslation('activity');
  const [json, setJson] = useState<string | null>(null);
  const [tier, setTier] = useState<LoomWritableTier>('user');
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [importToken, setImportToken] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const preview = useLoomReply(previewToken);
  const imported = useLoomReply(importToken);
  const plan =
    preview?.type === 'loom.bundle.plan' ? (preview.payload as LoomBundlePlanView) : null;
  const previewError =
    preview?.type === 'loom.error' ? (preview.payload as { message: string }).message : null;
  const result =
    imported?.type === 'loom.result'
      ? (imported.payload as LoomResultView)
      : imported?.type === 'loom.error'
        ? { ok: false, message: (imported.payload as { message: string }).message }
        : null;

  const review = (text: string, target: LoomWritableTier) => {
    setImportToken(null);
    setPreviewToken(requestLoom('loom.bundle.preview', { json: text, tier: target }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3" data-testid="loom-import">
      <header className="flex items-center gap-2">
        <h2 className="font-semibold text-base">{t('loom.import.title')}</h2>
        <button
          type="button"
          className="ml-auto p-1 text-muted-foreground hover:text-foreground"
          aria-label={t('loom.editor.close')}
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </button>
      </header>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <input
          type="file"
          accept=".json,application/json"
          aria-label={t('loom.import.file')}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const text = await file.text();
            setJson(text);
            review(text, tier);
          }}
        />
        <select
          className="h-8 rounded-md border border-input bg-background px-2 text-xs"
          value={tier}
          aria-label={t('loom.editor.tier')}
          onChange={(e) => {
            const next = e.target.value as LoomWritableTier;
            setTier(next);
            if (json) review(json, next);
          }}
        >
          <option value="user">{t('loom.editor.tierUser')}</option>
          <option value="project">{t('loom.editor.tierProject')}</option>
        </select>
      </div>
      {previewError ? <p className="text-red-600 text-xs">{previewError}</p> : null}
      {plan ? (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto text-xs">
          <p>{t('loom.import.summary', { root: plan.root, hash: plan.hash })}</p>
          <ul className="flex flex-col gap-1">
            {plan.items.map((item) => (
              <li key={`${item.kind}:${item.id}`} className="flex flex-col gap-1">
                <button
                  type="button"
                  className="flex items-center gap-2 text-left hover:underline"
                  onClick={() => setOpen(open === item.id ? null : item.id)}
                >
                  <span className="w-16 text-muted-foreground">{item.kind}</span>
                  <span className="font-mono">{item.id}</span>
                  <span
                    className={cn(
                      'rounded px-1.5',
                      item.state === 'new' && 'bg-emerald-500/15',
                      item.state === 'replaces' && 'bg-amber-500/15',
                      item.state === 'unchanged' && 'bg-muted',
                    )}
                  >
                    {t(`loom.import.state.${item.state}`)}
                  </span>
                </button>
                {open === item.id ? (
                  <LoomDiff before={item.current ?? ''} after={item.text} />
                ) : null}
              </li>
            ))}
          </ul>
          <h3 className="font-semibold">{t('loom.import.can')}</h3>
          <ul className="list-disc pl-4">
            {plan.capabilities.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          {result ? (
            <p className={cn(result.ok ? 'text-emerald-600' : 'text-red-600')}>{result.message}</p>
          ) : null}
          <Button
            size="sm"
            className="w-fit"
            disabled={!available || !json || result?.ok === true}
            onClick={() =>
              setImportToken(
                requestLoom('loom.bundle.import', { json, tier: plan.tier, expect: plan.hash }),
              )
            }
          >
            <Upload className="h-3.5 w-3.5" />
            {t('loom.import.run', {
              count: plan.items.filter((i) => i.state !== 'unchanged').length,
            })}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
