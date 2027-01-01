import type { ProtocolEnvelope } from '@wrongstack/webui-protocol';
import { record, rows } from './session-coercion';

/** The engine keeps at most this much of a note. */
export const REVIEW_NOTE_MAX = 4_000;

export interface SddRunRow {
  runId: string;
  title: string;
  status: string;
  total: number;
  completed: number;
  /** Tasks that wait for a person. */
  review: number;
  updatedAt: number;
}

export interface SddTaskRow {
  id: string;
  shortId: string;
  title: string;
  description: string;
  status: string;
  deps: string[];
  agentName: string;
  reviewReason: string;
  reviewNote: string;
  verificationDetail: string;
  merged: boolean;
}

/** A person's answer that the board does not show yet. */
export interface PendingReview {
  runId: string;
  decision: 'accept' | 'send_back';
  /** The server took the answer; a live run applies it from its queue. */
  taken: boolean;
}

export interface SddViewState {
  runs: SddRunRow[] | null;
  /** Tasks of every run this dialog has received, by run id. */
  tasks: Record<string, SddTaskRow[]>;
  /** By task id. */
  pending: Record<string, PendingReview>;
  error: string;
  /** What a person should know after an answer that worked. */
  hint: string;
  /** Counts the boards wiped by a destroy: list and run must be asked for again. */
  wiped: number;
}

export const EMPTY_SDD_VIEW: SddViewState = {
  runs: null,
  tasks: {},
  pending: {},
  error: '',
  hint: '',
  wiped: 0,
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export const isLive = (status: string) => status === 'running' || status === 'paused';

function newestFirst(runs: SddRunRow[]) {
  return [...runs].sort((a, b) => b.updatedAt - a.updatedAt);
}

function parseRun(value: unknown, counts = record(value)): SddRunRow | null {
  const run = record(value);
  if (!str(run.runId)) return null;
  return {
    runId: str(run.runId),
    title: str(run.title) || str(run.runId),
    status: str(run.status) || 'idle',
    total: num(counts.total),
    completed: num(counts.completed),
    review: num(counts.review),
    updatedAt: num(run.updatedAt),
  };
}

function parseTask(value: Record<string, unknown>): SddTaskRow | null {
  if (!str(value.id)) return null;
  return {
    id: str(value.id),
    shortId: str(value.shortId),
    title: str(value.title) || str(value.id),
    description: str(value.description),
    status: str(value.displayStatus) || str(value.status) || 'pending',
    deps: Array.isArray(value.deps) ? value.deps.filter((d) => typeof d === 'string') : [],
    agentName: str(value.agentName),
    reviewReason: str(value.reviewReason),
    reviewNote: str(value.reviewNote),
    verificationDetail: value.verificationState === 'failed' ? str(value.verificationDetail) : '',
    merged: value.merged === true,
  };
}

function present<T>(value: T | null): value is T {
  return value !== null;
}

/** Folds the `sdd.board.*` frames into what the Spec runs dialog shows. */
export function reduceSddFrame(view: SddViewState, frame: ProtocolEnvelope): SddViewState {
  switch (frame.type) {
    case 'sdd.board.list':
      return {
        ...view,
        runs: newestFirst(
          rows(record(frame.payload).boards)
            .map((run) => parseRun(run))
            .filter(present),
        ),
      };
    case 'sdd.board.snapshot': {
      // A destroy answers with an empty board: nothing seen so far is certain.
      if (!frame.payload) return { ...view, tasks: {}, pending: {}, wiped: view.wiped + 1 };
      const payload = record(frame.payload);
      const run = parseRun(payload, record(payload.progress));
      if (!run) return view;
      const tasks = rows(payload.tasks).map(parseTask).filter(present);
      const waiting = new Set(tasks.filter((t) => t.status === 'review').map((t) => t.id));
      // An answer the server took is settled when the task left the review, or
      // when the run ended without reading its queue: then it can be given again.
      const pending = Object.fromEntries(
        Object.entries(view.pending).filter(
          ([taskId, answer]) =>
            answer.runId !== run.runId ||
            !answer.taken ||
            (waiting.has(taskId) && isLive(run.status)),
        ),
      );
      return {
        ...view,
        runs: view.runs
          ? newestFirst([run, ...view.runs.filter((r) => r.runId !== run.runId)])
          : view.runs,
        tasks: { ...view.tasks, [run.runId]: tasks },
        pending,
      };
    }
    case 'sdd.board.review_result': {
      const result = record(frame.payload);
      const taskId = str(result.taskId);
      // Every window gets the result; it is news only where the answer was given.
      const answer = Object.hasOwn(view.pending, taskId) ? view.pending[taskId] : undefined;
      if (!answer) return view;
      const { [taskId]: _settled, ...rest } = view.pending;
      if (result.ok !== true) {
        return {
          ...view,
          pending: rest,
          error: str(result.reason) || 'The answer was not applied.',
        };
      }
      // The board of an ended run arrives before its result, a live run's after it.
      const runTasks = Object.hasOwn(view.tasks, answer.runId)
        ? view.tasks[answer.runId]
        : undefined;
      const waits = runTasks?.some((t) => t.id === taskId && t.status === 'review');
      return {
        ...view,
        pending: waits ? { ...rest, [taskId]: { ...answer, taken: true } } : rest,
        hint:
          result.needsRun === true
            ? 'Sent back. This run has ended: start the plan again to work on the task.'
            : view.hint,
      };
    }
    default:
      return view;
  }
}

/** Tasks that wait for a person first, the rest in the order of the plan. */
export function reviewFirst(tasks: SddTaskRow[]) {
  const waits = (task: SddTaskRow) => task.status === 'review';
  return { review: tasks.filter(waits), others: tasks.filter((task) => !waits(task)) };
}
