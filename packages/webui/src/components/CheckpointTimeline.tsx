import { History } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useWebSocket } from '@/hooks/useWebSocket';
import { useAppTranslation } from '@/i18n';
import { cn } from '@/lib/utils';
import { useActiveSessionId, useConfigStore } from '@/stores';
import type { WSServerMessage } from '@/types';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog';

type Listing = Extract<WSServerMessage, { type: 'session.checkpoints' }>['payload'];
const modes = ['files', 'conversation', 'both'] as const;
type Mode = (typeof modes)[number];
let sequence = 0;
function requestId() {
  return `checkpoint-${Date.now()}-${++sequence}`;
}

export interface CheckpointTimelineProps {
  open: boolean;
  onClose: () => void;
  className?: string | undefined;
}

export function CheckpointTimeline({ open, onClose, className }: CheckpointTimelineProps) {
  const { t } = useAppTranslation();
  const sessionId = useActiveSessionId();
  const connected = useConfigStore((s) => s.wsConnected);
  if (!open) return null;
  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className={cn('max-w-md max-h-[80dvh] overflow-y-auto bg-card', className)}>
        <DialogTitle className="flex items-center gap-2">
          <History className="size-5 text-primary" />
          {t('activity:checkpoint.heading')}
        </DialogTitle>
        <DialogDescription>
          {t('activity:checkpoint.review', {
            defaultValue:
              'Select a checkpoint to preview recovery. Nothing changes until you confirm.',
          })}
        </DialogDescription>
        {connected && sessionId ? (
          <Recovery key={sessionId} sessionId={sessionId} onClose={onClose} />
        ) : (
          <p role="alert">
            {t('activity:checkpoint.offline', {
              defaultValue: 'Connect to an active session to review checkpoints.',
            })}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Recovery({ sessionId, onClose }: { sessionId: string; onClose: () => void }) {
  const { client } = useWebSocket();
  const { t } = useAppTranslation();
  const [listing, setListing] = useState<Listing>();
  const [selected, setSelected] = useState<number>();
  const [mode, setMode] = useState<Mode>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const active = useRef<string | null>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const id = requestId();
    const offList = client.on('session.checkpoints', ({ payload }) => {
      if (payload.sessionId !== sessionId || payload.requestId !== id) return;
      if (payload.error) setError(payload.error);
      else setListing(payload);
    });
    const offResult = client.on('key.operation_result', ({ payload }) => {
      if (payload.sessionId && payload.sessionId !== sessionId) return;
      if (!active.current || payload.requestId !== active.current) return;
      active.current = null;
      if (payload.success) close.current();
      else setError(payload.message || 'Restore failed. Reopen checkpoints to review again.');
    });
    const sent = client.send(
      { type: 'session.checkpoints', payload: { sessionId, requestId: id, includeRevision: true } },
      { queueIfDisconnected: false },
    );
    if (!sent) setError('Could not load checkpoints. Reconnect and reopen the timeline.');
    return () => {
      offList();
      offResult();
    };
  }, [client, sessionId]);

  if (error)
    return (
      <p role="alert" className="break-words text-destructive">
        {error}
      </p>
    );
  if (!listing)
    return (
      <p role="status">
        {t('activity:checkpoint.loading', { defaultValue: 'Loading checkpoints…' })}
      </p>
    );
  const { checkpoints, journalRevision } = listing;
  if (!checkpoints.length) return <p>{t('activity:checkpoint.emptyTitle')}</p>;
  // Old servers silently interpret every mode as a combined rewind.
  if (listing.supportsRewindModes !== true || !journalRevision) {
    return (
      <p role="alert">
        {t('activity:checkpoint.unsupported', {
          defaultValue:
            'Cannot verify recovery options. Refresh or update the server before restoring.',
        })}
      </p>
    );
  }
  const target = checkpoints.find((cp) => cp.promptIndex === selected);
  if (!target) {
    return (
      <div className="min-w-0 divide-y divide-border">
        {[...checkpoints].reverse().map((cp) => (
          <button
            key={cp.promptIndex}
            type="button"
            className="flex w-full items-center gap-3 rounded-md p-3 text-left hover:bg-accent"
            onClick={() => setSelected(cp.promptIndex)}
          >
            <span className="font-mono text-muted-foreground">#{cp.promptIndex}</span>
            <span className="truncate">{cp.promptPreview}</span>
            <span className="ml-auto text-xs text-primary">
              {t('activity:checkpoint.preview', { defaultValue: 'Preview' })}
            </span>
          </button>
        ))}
      </div>
    );
  }
  const affected = checkpoints.filter((cp) => cp.promptIndex >= target.promptIndex);
  const labels = {
    files: t('activity:checkpoint.filesOnly', {
      defaultValue: 'Files only — overwrite workspace edits and keep the conversation.',
    }),
    conversation: t('activity:checkpoint.conversationOnly', {
      defaultValue: 'Conversation only — remove this turn and later history, keeping files.',
    }),
    both: t('activity:checkpoint.both', {
      defaultValue: 'Both — overwrite workspace edits and remove this turn and later history.',
    }),
  };
  return (
    <>
      <div className="min-w-0 rounded-md bg-muted p-3 text-sm">
        <p className="break-words font-medium">
          #{target.promptIndex} · {target.promptPreview}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {t('activity:checkpoint.scope', {
            defaultValue:
              'Listed checkpoints: {{turns}} · File snapshots: {{snapshots}} (paths may repeat)',
            turns: affected.length,
            snapshots: affected.reduce((sum, cp) => sum + cp.fileCount, 0),
          })}
        </p>
      </div>
      <fieldset disabled={pending} className="space-y-2">
        <legend className="font-medium">
          {t('activity:checkpoint.restoreScope', { defaultValue: 'What should be restored?' })}
        </legend>
        {modes.map((choice) => (
          <label
            key={choice}
            className="flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm hover:bg-accent"
          >
            <input
              type="radio"
              name="recovery"
              checked={mode === choice}
              onChange={() => setMode(choice)}
            />
            {labels[choice]}
          </label>
        ))}
      </fieldset>
      <div className="flex justify-between gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setMode(undefined);
            setSelected(undefined);
          }}
        >
          {t('activity:checkpoint.back', { defaultValue: 'Back' })}
        </button>
        <button
          type="button"
          className="rounded-md bg-destructive px-3 py-2 text-destructive-foreground disabled:opacity-50"
          disabled={!mode || pending}
          onClick={() => {
            if (!mode || active.current) return;
            const id = requestId();
            active.current = id;
            setPending(true);
            const sent = client.send(
              {
                type: 'session.rewind',
                payload: {
                  sessionId,
                  requestId: id,
                  checkpointIndex: target.promptIndex,
                  expectedJournalRevision: journalRevision,
                  mode,
                },
              },
              { queueIfDisconnected: false },
            );
            if (!sent) {
              active.current = null;
              setError('Restore not sent. Reconnect and review the checkpoint again.');
            }
          }}
        >
          {pending
            ? t('activity:checkpoint.restoring', { defaultValue: 'Restoring…' })
            : t('activity:checkpoint.confirm', { defaultValue: 'Confirm restore' })}
        </button>
      </div>
    </>
  );
}
