import { ShieldAlert } from 'lucide-react';
import { memo } from 'react';
import { useAppTranslation } from '@/i18n';
import { openMainView } from '@/lib/view-navigation';
import type { ChatMessage } from '@/stores';
import { chatLane } from '@/stores/chat-lanes';
import { useChimeraHubStore } from '@/stores/chimera-hub-store';
import { ChimeraFollowupButton } from '../ChimeraFollowupButton';

/**
 * ChimeraReportCard — an actionable Chimera review report, surfaced IN the
 * transcript of the tab whose session was reviewed.
 *
 * Why a card and not just a toast: the toast vanishes; the review outlives it.
 * When the leader of this tab has finished its run and is waiting, this card
 * is the standing "you need to take action" surface, and its single button
 * auto-submits a well-formed prompt to THAT tab's leader through the normal
 * user-message path — no retyping, no mailbox spelunking.
 *
 * Gating: while the lane is busy (a run is active) the button is disabled —
 * the card waits, like the user would, instead of interrupting a live run.
 * After the prompt is sent the card flips to a sent state and can never
 * double-fire (both `chimeraReport.actionedAt` on the message and
 * `actionedAt` in the chimera-reports store record it).
 */
export const ChimeraReportCard = memo(function ChimeraReportCard({
  message,
  sessionId,
}: {
  message: ChatMessage;
  sessionId: string;
}) {
  const report = message.chimeraReport;
  const { t } = useAppTranslation();
  if (!report) return null;
  return (
    <div
      className="mx-auto max-w-6xl w-full px-3 sm:px-5 lg:px-6 py-1"
      data-chimera-report-card={report.reportId}
    >
      <div className="rounded-xl border border-warning/30 bg-warning/[0.06] px-4 py-3 space-y-2">
        <div className="flex items-baseline gap-2 text-sm font-semibold min-w-0">
          <span aria-hidden>🦂</span>
          <span className="shrink-0">{t('activity:chimeraReport.heading')}</span>
          <span className="text-xs font-normal text-muted-foreground truncate">
            {t('activity:chimeraReport.reportLabel', { id: report.reportId })}
          </span>
        </div>
        <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">
          {message.content}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {report.actionable && (
            <ChimeraFollowupButton
              sessionId={sessionId}
              reportId={report.reportId}
              actionedAt={report.actionedAt}
              onSent={(actionedAt) =>
                chatLane(sessionId).updateMessage(message.id, {
                  chimeraReport: { ...report, actionedAt },
                })
              }
            />
          )}
          <button
            type="button"
            onClick={() => {
              useChimeraHubStore.getState().selectReport(report.reportId);
              openMainView('chimera');
            }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            <ShieldAlert size={14} />
            <span>{t('activity:chimeraReport.openInHub')}</span>
          </button>
        </div>
      </div>
    </div>
  );
});
