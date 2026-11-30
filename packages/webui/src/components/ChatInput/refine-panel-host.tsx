import { resolvePreviewAction } from '@wrongstack/core/execution/refine-decisions';
import { preserveWorkflowTags } from '@wrongstack/webui-protocol';
import type React from 'react';
import { useAppTranslation } from '@/i18n';
import { useUIStore } from '@/stores';
import type { QueuedItem, QueueMode } from '@/stores/chat-store';
import type { WSUserMessageImage } from '@/types';
import { ModelPickDialog } from '../ModelPickDialog.js';
import type { RefineDecision } from '../RefinePanel.js';
import { RefinePanel } from '../RefinePanel.js';
import { toWireImages } from './image-attachments.js';

const REFINE_RETRY_FEEDBACK =
  'Make another pass that is sharper and more self-contained. Use the provided project memory, current session context, and recent conversation only to resolve references and preserve project vocabulary; keep the original scope unchanged.';

interface ChatInputRefinePanelHostProps {
  enhanceEnabled: boolean;
  refinePickOpen: boolean;
  setRefinePickOpen: (open: boolean) => void;
  refineModel:
    | ((
        text: string,
        opts?: {
          timeoutMs?: number;
          provider?: string;
          model?: string;
          previousRefined?: string;
          previousEnglish?: string;
          retryFeedback?: string;
        },
      ) => void)
    | undefined;
  clientConnected: boolean;
  addUserMessage: (content: string, images?: QueuedItem['images']) => void;
  setLoading: (loading: boolean) => void;
  sendMessage: (
    text: string,
    images?: WSUserMessageImage[] | undefined,
    freshContext?: boolean,
  ) => void;
  /** True while a run is in flight. Used to tell the mid-run (pre-queue)
   *  refinement path — which carries a preserved submit mode — apart from the
   *  idle path that sends directly. */
  isLoading: boolean;
  /** Enqueue the approved text with its preserved mode so the run.result
   *  drain dispatches it (btw → mailbox injection, queue → regular send). */
  enqueue: (text: string, mode?: QueueMode, images?: QueuedItem['images']) => void;
  setInput: React.Dispatch<React.SetStateAction<string>>;
  resolveCancelInput: (prev: string, original: string) => string;
  notConnectedDraftKept: () => void;
}

export function ChatInputRefinePanelHost({
  enhanceEnabled,
  refinePickOpen,
  setRefinePickOpen,
  refineModel,
  clientConnected,
  addUserMessage,
  setLoading,
  sendMessage,
  isLoading,
  enqueue,
  setInput,
  resolveCancelInput,
  notConnectedDraftKept,
}: ChatInputRefinePanelHostProps) {
  const { t } = useAppTranslation();
  const refinePanel = useUIStore((s) => s.refinePanel);
  const setRefinePanel = useUIStore((s) => s.setRefinePanel);

  if (!refinePanel || !enhanceEnabled) {
    return (
      <ModelPickDialog
        open={refinePickOpen}
        title={t('activity:refine.pickModelTitle')}
        hint={t('activity:refine.pickModelHint')}
        onClose={() => setRefinePickOpen(false)}
        onPick={() => undefined}
      />
    );
  }

  const retryContext =
    (refinePanel.status ?? 'ready') === 'ready'
      ? {
          previousRefined: refinePanel.refined,
          previousEnglish: refinePanel.english,
          retryFeedback: REFINE_RETRY_FEEDBACK,
        }
      : {};

  const handleDecision = (decision: RefineDecision): void => {
    const { original, refined, english } = refinePanel;
    const plan = resolvePreviewAction(decision, { original, refined, english });

    if (plan.action === 'cancel') {
      setRefinePanel(null);
      setInput((prev) => resolveCancelInput(prev, original));
      return;
    }

    if (plan.action === 'edit') {
      setInput(preserveWorkflowTags(plan.text, original));
      setRefinePanel(null);
      return;
    }

    const text = plan.action === 'send' ? preserveWorkflowTags(plan.text, original) : original;

    const preservedMode = refinePanel.mode;
    const preservedImages = refinePanel.images;
    setRefinePanel(null);

    // Mid-run refinement (the pre-queue path in misc-handlers) carries the
    // submit mode that was active when the user typed. Preserve it: enqueue
    // with that mode so the run.result drain dispatches it correctly (btw →
    // mailbox injection without starting a new run; queue → regular send
    // after the current run). Mirrors ChatInput.submitWith's mustEnqueue
    // path. If the run finished while the panel was open (!isLoading), fall
    // through to a direct send below.
    if (preservedMode !== undefined && isLoading) {
      enqueue(text, preservedMode, preservedImages);
      return;
    }

    if (clientConnected) {
      const wireImages =
        preservedImages && preservedImages.length > 0 ? toWireImages(preservedImages) : undefined;
      addUserMessage(text, preservedImages);
      setLoading(true);
      if (refinePanel.freshContext === true) sendMessage(text, wireImages, true);
      else sendMessage(text, wireImages);
    } else {
      setInput(text);
      notConnectedDraftKept();
    }
  };

  return (
    <>
      <RefinePanel
        original={refinePanel.original}
        refined={preserveWorkflowTags(refinePanel.refined, refinePanel.original)}
        english={preserveWorkflowTags(refinePanel.english, refinePanel.original)}
        status={refinePanel.status}
        error={refinePanel.error}
        fallbackRef={refinePanel.fallbackRef}
        provider={refinePanel.provider}
        model={refinePanel.model}
        onStartRefine={() => {
          const current = useUIStore.getState().refinePanel;
          if (!current) return;
          setRefinePanel({ ...current, status: 'refining' });
          refineModel?.(current.original);
        }}
        onRetry={() => {
          setRefinePanel({ ...refinePanel, status: 'refining', retried: true });
          refineModel?.(refinePanel.original, { timeoutMs: 180_000, ...retryContext });
        }}
        onRetryFallback={(ref) => {
          const slash = ref.indexOf('/');
          const provider = slash === -1 ? undefined : ref.slice(0, slash);
          const model = slash === -1 ? ref : ref.slice(slash + 1);
          if (!provider || !model) return;
          setRefinePanel({ ...refinePanel, provider, model, status: 'refining', retried: true });
          refineModel?.(refinePanel.original, { timeoutMs: 180_000, provider, model });
        }}
        onPickModel={() => setRefinePickOpen(true)}
        onCopyToInput={(copied) => {
          setRefinePanel(null);
          setInput(preserveWorkflowTags(copied, refinePanel.original));
        }}
        onDecision={handleDecision}
      />

      <ModelPickDialog
        open={refinePickOpen}
        title={t('activity:refine.pickModelTitle')}
        hint={t('activity:refine.pickModelHint')}
        onClose={() => setRefinePickOpen(false)}
        onPick={(candidate) => {
          setRefinePickOpen(false);
          const current = useUIStore.getState().refinePanel;
          if (!current) return;
          const candidateRetryContext =
            (current.status ?? 'ready') === 'ready'
              ? {
                  previousRefined: current.refined,
                  previousEnglish: current.english,
                  retryFeedback: REFINE_RETRY_FEEDBACK,
                }
              : {};
          setRefinePanel({
            ...current,
            provider: candidate.provider,
            model: candidate.model,
            status: 'refining',
            retried: true,
          });
          refineModel?.(current.original, {
            timeoutMs: 180_000,
            provider: candidate.provider,
            model: candidate.model,
            ...candidateRetryContext,
          });
        }}
      />
    </>
  );
}
