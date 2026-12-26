'use client';

import { ArrowLeft, Check, ChevronRight, ClipboardCheck, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  EMPTY_SDD_VIEW,
  isLive,
  type PendingReview,
  REVIEW_NOTE_MAX,
  reduceSddFrame,
  reviewFirst,
  type SddRunRow,
  type SddTaskRow,
  type SddViewState,
} from '../lib/sdd-view';
import type { SessionController } from '../lib/use-session';
import { Modal } from './dialogs';
import './loom-pipelines.css';
import './sdd-runs.css';

const label = (status: string) => status.replaceAll('_', ' ');

/**
 * SDD in VibeUI: the project's running and finished runs, their tasks, and the
 * answer to a task that waits for a person. Planning, models and clean-up stay
 * in the WebUI and the desktop app.
 */
export function SddRuns({
  controller,
  onClose,
}: {
  controller: Pick<SessionController, 'send' | 'subscribe' | 'connection'>;
  onClose: () => void;
}) {
  const { send, subscribe, connection } = controller;
  const [view, setView] = useState<SddViewState>(EMPTY_SDD_VIEW);
  const [openRun, setOpenRun] = useState('');
  const online = connection === 'open';
  const { wiped } = view;

  useEffect(
    () =>
      subscribe((frame) => {
        if (frame.type.startsWith('sdd.board.')) setView((v) => reduceSddFrame(v, frame));
      }),
    [subscribe],
  );
  // An answer sent into a lost connection may not have arrived: the board that
  // is loaded after the reconnect says what happened to it.
  useEffect(() => {
    if (!online) setView((v) => ({ ...v, pending: {} }));
  }, [online]);
  // Asked for again after a reconnect and after a destroy (`wiped`).
  useEffect(() => {
    if (online) send('sdd.board.list', {});
  }, [online, wiped, send]);
  useEffect(() => {
    if (online && openRun) send('sdd.board.get', { runId: openRun });
  }, [online, openRun, wiped, send]);

  const show = (runId: string) => {
    setView((v) => ({ ...v, error: '', hint: '' }));
    setOpenRun(runId);
  };
  const answer = (taskId: string, decision: PendingReview['decision'], note?: string) => {
    const sent = send(
      decision === 'accept' ? 'sdd.board.accept_task' : 'sdd.board.send_back_task',
      { runId: openRun, taskId, ...(note ? { note } : {}) },
    );
    setView((v) =>
      sent
        ? {
            ...v,
            error: '',
            hint: '',
            pending: { ...v.pending, [taskId]: { runId: openRun, decision, taken: false } },
          }
        : { ...v, error: 'Your answer was not sent. Reconnect and try again.' },
    );
    return sent;
  };

  const run = view.runs?.find((r) => r.runId === openRun);
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Spec runs"
      icon={<ClipboardCheck size={20} />}
      description="Follow the project's SDD runs and answer the tasks that wait for you."
      wide
    >
      <div className="loom-shell" data-testid="sdd-runs">
        {openRun && (
          <button type="button" className="loom-back" onClick={() => show('')}>
            <ArrowLeft size={14} /> All runs
          </button>
        )}
        {view.error && (
          <p role="alert" className="form-error">
            {view.error}
          </p>
        )}
        {view.hint && (
          <p role="status" className="panel-hint">
            {view.hint}
          </p>
        )}
        {!online && <p role="status">Reconnect to see runs and answer tasks.</p>}
        {online && !view.runs && <p role="status">Loading runs…</p>}
        {view.runs && !openRun && <RunList runs={view.runs} onOpen={show} />}
        {view.runs && openRun && !run && (
          <p role="status" className="panel-hint">
            This run is no longer stored.
          </p>
        )}
        {run && (
          <RunTasks
            run={run}
            tasks={view.tasks[run.runId]}
            pending={view.pending}
            online={online}
            onAnswer={answer}
          />
        )}
      </div>
    </Modal>
  );
}

function RunList({ runs, onOpen }: { runs: SddRunRow[]; onOpen: (runId: string) => void }) {
  if (!runs.length)
    return (
      <p className="panel-hint">
        No SDD runs yet. Type <code>/sdd</code> in the chat, or plan one in the WebUI.
      </p>
    );
  return (
    <section className="loom-section" aria-label="Runs">
      {runs.map((run) => (
        <button
          type="button"
          className="loom-run-row"
          key={run.runId}
          onClick={() => onOpen(run.runId)}
        >
          <StatusChip status={run.status} />
          <span className="loom-run-name">
            {run.title}
            {run.review > 0 && (
              <strong className="sdd-waiting"> · {run.review} waiting for you</strong>
            )}
          </span>
          <small>
            {run.completed}/{run.total} · {new Date(run.updatedAt).toLocaleString()}
          </small>
          <ChevronRight size={13} />
        </button>
      ))}
    </section>
  );
}

function StatusChip({ status }: { status: string }) {
  return <span className={`loom-status sdd-status-${status}`}>{label(status)}</span>;
}

function RunTasks({
  run,
  tasks,
  pending,
  online,
  onAnswer,
}: {
  run: SddRunRow;
  tasks: SddTaskRow[] | undefined;
  pending: SddViewState['pending'];
  online: boolean;
  onAnswer: (taskId: string, decision: PendingReview['decision'], note?: string) => boolean;
}) {
  const { review, others } = reviewFirst(tasks ?? []);
  return (
    <section className="loom-run" aria-label={`Run ${run.title}`}>
      <header>
        <h2>{run.title}</h2>
        <StatusChip status={run.status} />
        <small>
          {run.completed} of {run.total} tasks done
        </small>
      </header>
      {!tasks && <p role="status">Loading tasks…</p>}
      {review.length > 0 && (
        <section className="loom-section" aria-label="Waiting for you">
          <h2>Waiting for you</h2>
          {review.map((task) => (
            <ReviewCard
              key={task.id}
              task={task}
              live={isLive(run.status)}
              pending={Object.hasOwn(pending, task.id)}
              online={online}
              onAnswer={(decision, note) => onAnswer(task.id, decision, note)}
            />
          ))}
        </section>
      )}
      {others.length > 0 && (
        <section className="loom-section" aria-label="Tasks">
          <h2>Tasks</h2>
          {others.map((task) => (
            <details className="sdd-task" key={task.id}>
              <summary>
                <StatusChip status={task.status} />
                <span className="sdd-task-name">
                  <code>{task.shortId}</code> {task.title}
                </span>
                {task.agentName && <small>{task.agentName}</small>}
              </summary>
              <TaskText task={task} />
            </details>
          ))}
        </section>
      )}
    </section>
  );
}

function TaskText({ task }: { task: SddTaskRow }) {
  return (
    <div className="sdd-task-text">
      {task.description && <p>{task.description}</p>}
      {task.deps.length > 0 && <p>Waits for {task.deps.join(', ')}</p>}
      {task.verificationDetail && <p className="form-error">{task.verificationDetail}</p>}
      {task.reviewNote && <p>Your note: {task.reviewNote}</p>}
    </div>
  );
}

function ReviewCard({
  task,
  live,
  pending,
  online,
  onAnswer,
}: {
  task: SddTaskRow;
  live: boolean;
  pending: boolean;
  online: boolean;
  onAnswer: (decision: PendingReview['decision'], note?: string) => boolean;
}) {
  const [note, setNote] = useState<string | null>(null);
  const disabled = pending || !online;
  return (
    <article className="sdd-review" aria-label={task.title}>
      <strong>
        <code>{task.shortId}</code> {task.title}
      </strong>
      {task.reviewReason && <p>{task.reviewReason}</p>}
      <TaskText task={task} />
      {task.merged && (
        <p className="fine-print">
          If you send the task back, code that is already merged stays and the next attempt corrects
          it.
        </p>
      )}
      {note !== null && (
        <textarea
          rows={3}
          value={note}
          maxLength={REVIEW_NOTE_MAX}
          disabled={disabled}
          aria-label="What should change? (optional)"
          placeholder="What should change? (optional)"
          onChange={(event) => setNote(event.target.value)}
        />
      )}
      <div className="loom-choices">
        {note === null ? (
          <>
            <button
              type="button"
              className="primary-button"
              disabled={disabled}
              onClick={() => onAnswer('accept')}
            >
              <Check size={13} /> Accept
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={disabled}
              onClick={() => setNote('')}
            >
              <Undo2 size={13} /> Send back…
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="primary-button"
              disabled={disabled}
              onClick={() => onAnswer('send_back', note.trim())}
            >
              <Undo2 size={13} /> Send back
            </button>
            <button
              type="button"
              className="secondary-button"
              disabled={pending}
              onClick={() => setNote(null)}
            >
              Cancel
            </button>
          </>
        )}
      </div>
      {pending && (
        <p role="status" className="panel-hint">
          {live ? 'Sent. The run applies your answer in a moment.' : 'Applying your answer…'}
        </p>
      )}
    </article>
  );
}
