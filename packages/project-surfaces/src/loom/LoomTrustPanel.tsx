import type { LoomResultView, LoomTrustView } from '@wrongstack/webui-protocol';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAppTranslation } from '../lib/i18n';
import { cn } from '../lib/utils';
import { Button } from '../ui/button';
import { requestLoom, useLoomReply } from './loom-store';

/**
 * Approve a project pipeline (design §9): what it can do, the items it uses,
 * then an approval pinned to exactly this review. Any later edit needs a new one.
 */
export function LoomTrustPanel({
  pipelineRef,
  available,
}: {
  pipelineRef: string;
  available: boolean;
}) {
  const { t } = useAppTranslation('activity');
  const [reviewToken, setReviewToken] = useState<string | null>(null);
  const [approveToken, setApproveToken] = useState<string | null>(null);
  const review = useLoomReply(reviewToken);
  const approved = useLoomReply(approveToken);
  useEffect(() => {
    setReviewToken(requestLoom('loom.trust.review', { ref: pipelineRef }));
  }, [pipelineRef]);
  useEffect(() => {
    if (approved?.type === 'loom.result' && (approved.payload as LoomResultView).ok) {
      setReviewToken(requestLoom('loom.trust.review', { ref: pipelineRef }));
    }
  }, [approved, pipelineRef]);

  if (!review) return <p className="text-muted-foreground text-xs">{t('loom.loading')}</p>;
  if (review.type === 'loom.error') {
    return (
      <p className="text-red-600 text-xs">{(review.payload as { message: string }).message}</p>
    );
  }
  const view = review.payload as LoomTrustView;
  const result =
    approved?.type === 'loom.result'
      ? (approved.payload as LoomResultView)
      : approved?.type === 'loom.error'
        ? { ok: false, message: (approved.payload as { message: string }).message }
        : null;
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border border-amber-500/50 bg-amber-500/5 p-3 text-xs"
      data-testid="loom-trust"
    >
      <h3 className="font-semibold text-sm">{t('loom.trust.title', { ref: view.ref })}</h3>
      <p className="text-muted-foreground">{t('loom.trust.hint')}</p>
      <ul className="list-disc pl-4">
        {view.capabilities.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {view.dynamic.map((line) => (
          <li key={line} className="text-amber-700 dark:text-amber-300">
            {t('loom.trust.dynamic', { line })}
          </li>
        ))}
      </ul>
      <div className="text-muted-foreground">
        {t('loom.trust.items')}{' '}
        {view.items.map((item) => (
          <span key={item.ref} className="mr-2 font-mono">
            {item.kind}:{item.ref}
          </span>
        ))}
      </div>
      {result ? (
        <p className={cn(result.ok ? 'text-emerald-600' : 'text-red-600')}>{result.message}</p>
      ) : null}
      {view.trusted ? (
        <p className="flex items-center gap-1 text-emerald-600">
          <ShieldCheck className="h-3.5 w-3.5" />
          {t('loom.trust.trusted')}
        </p>
      ) : (
        <Button
          type="button"
          size="sm"
          className="w-fit"
          disabled={!available}
          onClick={() =>
            setApproveToken(requestLoom('loom.trust.approve', { ref: view.ref, expect: view.hash }))
          }
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {t('loom.trust.approve')}
        </Button>
      )}
    </div>
  );
}
