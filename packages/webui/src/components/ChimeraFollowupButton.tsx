import { useState } from 'react';
import { useAppTranslation } from '@/i18n';
import { getWSClient } from '@/lib/ws-client';
import { chatLane, DEFAULT_LANE_ID, useChatLanes } from '@/stores/chat-lanes';
import { useChimeraReportsStore } from '@/stores/chimera-reports-store';

/** Only an explicit click in a bound, idle session can start the leader. The
 * leader's briefing extension owns the durable open → actioned transition. */
export function ChimeraFollowupButton({
  sessionId,
  reportId,
  actionedAt,
  onSent,
}: {
  sessionId: string;
  reportId: string;
  actionedAt?: number | null | undefined;
  onSent?: (at: number) => void;
}) {
  const { t } = useAppTranslation();
  const lane = useChatLanes((s) =>
    Object.hasOwn(s.lanes, sessionId) ? s.lanes[sessionId] : undefined,
  );
  const recorded = useChimeraReportsStore((s) =>
    Object.hasOwn(s.bySession, sessionId)
      ? s.bySession[sessionId]?.find((r) => r.reportId === reportId)
      : undefined,
  );
  const [submitted, setSubmitted] = useState<string>();
  const sent = submitted === reportId || actionedAt != null || recorded?.actionedAt != null;
  const busy = lane?.isLoading;
  const disabled = sent || busy || !lane || !sessionId || sessionId === DEFAULT_LANE_ID;
  const send = () => {
    const client = getWSClient();
    if (
      disabled ||
      client.isConnected === false ||
      useChatLanes.getState().lanes[sessionId]?.isLoading !== false
    )
      return;
    const prompt = `Take a look at the tasks mentioned in this Chimera report (${reportId}) — verify the findings against current code, address confirmed issues under normal permissions, and record the outcomes.`;
    client.sendMessage(prompt, undefined, false, sessionId);
    const target = chatLane(sessionId);
    target.addMessage({ role: 'user', content: prompt });
    target.patch({ isLoading: true });
    const at = Date.now();
    setSubmitted(reportId);
    const registry = useChimeraReportsStore.getState();
    registry.markActioned(sessionId, reportId, at);
    onSent?.(at);
  };
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={send}
      title={
        sent
          ? t('activity:chimeraReport.buttonSentTitle')
          : busy
            ? t('activity:chimeraReport.buttonBusyTitle')
            : !lane
              ? 'Open the reviewed session first'
              : t('activity:chimeraReport.buttonTitle')
      }
      className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground"
    >
      {busy
        ? t('activity:chimeraReport.busyLabel')
        : sent
          ? t('activity:chimeraReport.sentLabel')
          : t('activity:chimeraReport.actionLabel')}
    </button>
  );
}
