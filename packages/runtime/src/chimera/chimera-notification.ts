import type { EventBus } from '@wrongstack/contracts/kernel';
import type { RemoteMailbox } from '@wrongstack/coordination';
import { toErrorMessage } from '@wrongstack/core/utils';
import { truncateAtCodePointBoundary } from './chimera-review-task.js';

/** Deliver one passive result. Mail transport and acknowledgement failures are
 * independent of report persistence and must never suppress the UI event. */
export async function publishChimeraReport(input: {
  events: EventBus;
  mailbox: Pick<RemoteMailbox, 'send' | 'ack'>;
  appendNotice: (message: string) => Promise<void>;
  reportId: string;
  sessionId: string;
  fileCount: number;
  findingCount: number;
  hasActionableFindings: boolean;
  allClear: boolean;
  reviewText: string;
  summary: string;
  directive: string;
  persisted: boolean;
}): Promise<void> {
  const { events, mailbox, reportId, sessionId, fileCount, reviewText, persisted } = input;
  const subject = `🦂 Chimera report ready — ${fileCount} file(s) checked`;
  const metadata = { subject, autoFixMode: 'off', fileCount, reviewLength: reviewText.length };
  const excerpt =
    reviewText.length > 7500
      ? truncateAtCodePointBoundary(reviewText, 7500) +
        (persisted ? '\n… Full report in Chimera Reviews.' : '\n… Report truncated.')
      : reviewText;
  const storageNote = persisted ? '' : ' Report storage failed.';
  let messageId: string | undefined;
  try {
    const sent = await mailbox.send({
      from: 'chimera-review',
      to: 'leader',
      type: 'result',
      audience: 'leaders',
      priority: 'normal',
      sessionAffinity: { sessionId, reportId, kind: 'chimera.review' },
      subject,
      body: `Chimera report (${reportId}) — ${input.directive}${storageNote}\n\n${excerpt}`,
    });
    if (!sent?.id) throw new Error('mailbox.send returned no message id');
    messageId = sent.id;
    events.emitCustom('chimera.mailbox_delivered', { ...metadata, messageId });
  } catch (error) {
    const reason = toErrorMessage(error);
    events.emitCustom('chimera.mailbox_failed', {
      ...metadata,
      error: reason,
      reportId,
      sessionId,
    });
    await input.appendNotice(`🦂 Chimera report ${reportId}: mailbox delivery failed: ${reason}`);
  }
  if (messageId && input.allClear) {
    try {
      await mailbox.ack({
        messageId,
        readerId: 'chimera',
        completed: true,
        outcome: 'Review completed with no actionable findings.',
      });
    } catch (error) {
      console.warn(
        JSON.stringify({
          level: 'warn',
          event: 'execution.chimera_mailbox_completion_failed',
          messageId,
          message: toErrorMessage(error),
        }),
      );
    }
  }
  events.emitCustom('chimera.report_available', {
    reportId,
    sessionId,
    fileCount,
    findingCount: input.findingCount,
    hasActionableFindings: input.hasActionableFindings && persisted,
    message: `${input.summary}${storageNote}${messageId ? '' : ' Mailbox delivery failed.'}`,
    ...(messageId ? { messageId } : {}),
  });
}
