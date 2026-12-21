import { toErrorMessage } from '@wrongstack/core/utils/error';
import { create } from 'zustand';
import { toast } from '@/components/Toaster';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { applyModelSwitch, type ModelSwitchTarget } from '@/lib/apply-model-switch';
import { useSessionStore } from '@/stores/session-store';

// Both entry points share progress, even after the popover unmounts. Other tabs stay usable.
const usePending = create(() => new Map<string | undefined, string>());

export function useModelSwitch(provider: string, model: string, dismiss: () => void) {
  const { t } = useAppTranslation();
  const { switchModel } = useWebSocket();
  const id = useSessionStore((s) => s.session?.id);
  const switching = usePending((s) => s.get(id) ?? null);
  const choose = async (target: ModelSwitchTarget) => {
    if (usePending.getState().has(id)) return;
    dismiss();
    if (target.provider === provider && target.model === model) return;
    const label = `${target.provider} / ${target.model}`;
    usePending.setState((prev) => new Map(prev).set(id, label), true);
    try {
      const result = await switchModel(target.provider, target.model);
      if (!result.success) {
        toast.error(result.message);
        return;
      }
      // The socket handler owns parked sessions. Never patch the newly focused tab.
      if (useSessionStore.getState().session?.id !== id) return;
      applyModelSwitch(target);
      toast.success(
        t(
          result.runActive
            ? 'settings:toast.modelSwitchedRunActive'
            : 'settings:toast.modelSwitchedNextRequest',
          {
            from: `${provider} / ${model}`,
            to: label,
          },
        ),
      );
    } catch (error) {
      toast.error(toErrorMessage(error));
    } finally {
      usePending.setState((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      }, true);
    }
  };
  return { switching, choose };
}
