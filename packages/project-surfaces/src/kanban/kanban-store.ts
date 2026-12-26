import type {
  KanbanBoard,
  KanbanBoardHistoryEntry,
  KanbanBoardSummary,
  KanbanColumn,
  KanbanQueueHealth,
  KanbanSupervisorSnapshot,
  KanbanTask,
  KanbanWorkbenchSnapshot,
} from '@wrongstack/kanban';
import { create } from 'zustand';
import { isKanbanBoardActive } from './kanban-board-active';
import { BARE_TASK_REPLY_TYPES } from './kanban-request-id';

export { withKanbanRequestId } from './kanban-request-id';

/**
 * A verification spinner older than this is a ghost: its
 * verification_completed either failed, was cancelled, or belongs to a
 * board the user has left. Real verifications finish in seconds.
 */
const VERIFICATION_SPINNER_TTL_MS = 5 * 60 * 1000;

/**
 * Bare-task replies (`BARE_TASK_REPLY_TYPES`) carry no board id. The board their
 * stamped request named is remembered under its requestId, so a reply for a
 * board the user has since left is not folded into the board now open. Keyed by
 * id, never by type order: a lost reply cannot shift another onto the wrong board.
 */
const MAX_PENDING_TASK_REPLIES = 64;
const taskReplyBoards = new Map<string, string>();

function rememberTaskReplyBoard(type: string, payload: Record<string, unknown> | undefined): void {
  const requestId = payload?.requestId;
  const boardId = payload?.boardId;
  if (!BARE_TASK_REPLY_TYPES.has(type) || typeof requestId !== 'string' || !requestId) return;
  if (typeof boardId !== 'string' || !boardId) return;
  taskReplyBoards.set(requestId, boardId);
  while (taskReplyBoards.size > MAX_PENDING_TASK_REPLIES) {
    const oldest = taskReplyBoards.keys().next().value;
    if (oldest === undefined) break;
    taskReplyBoards.delete(oldest);
  }
}

/** The board the reply's request named; undefined for a reply nothing here stamped. */
function takeTaskReplyBoard(payload: KanbanResultPayload): string | undefined {
  const requestId = (payload as { requestId?: unknown }).requestId;
  if (typeof requestId !== 'string') return undefined;
  const boardId = taskReplyBoards.get(requestId);
  taskReplyBoards.delete(requestId);
  return boardId;
}

export interface KanbanResultPayload {
  success: boolean;
  data?: unknown;
  error?: string | undefined;
}

interface KanbanState {
  boards: KanbanBoardSummary[];
  /** Snapshots may outlive deletion; keep the fence until project reset or explicit creation. */
  deletedBoardIds: ReadonlySet<string>;
  boardTotal: number;
  activeBoardTotal: number;
  orphanedBoardTotal: number;
  activeBoardId: string | null;
  activeBoard: KanbanBoard | null;
  loading: boolean;
  lastOutboundAction: string | null;
  lastOutboundBoardId: string | null;
  error: string | null;
  queueHealth: KanbanQueueHealth | null;
  supervisorSnapshot: KanbanSupervisorSnapshot | null;
  workbench: KanbanWorkbenchSnapshot | null;
  /** Live verification runs keyed by `${boardId}:${taskId}` (spinner state). */
  verificationActivity: Record<string, { startedAt: number }>;
  /** Board-level history for the active board (created/updated/deleted/…). */
  boardHistory: KanbanBoardHistoryEntry[];
  fetchBoardHistory: (boardId: string) => void;
  setLoading: (loading: boolean) => void;
  setActiveBoardId: (id: string | null) => void;
  setError: (error: string | null) => void;
  setQueueHealth: (health: KanbanQueueHealth | null) => void;
  handleResult: (type: string, payload: KanbanResultPayload) => void;
  /**
   * Mark a kanban outbound call as in-flight. Caller is still responsible for
   * putting the message on the wire (KanbanView owns ws.send); this only
   * surfaces the loading spinner and ensures handleResult's failure path can
   * clear it. Returns the action type so callers can correlate results.
   */
  sendKanban: (type: string, payload?: Record<string, unknown>) => string;
  transitionTask: (
    boardId: string,
    taskId: string,
    to: 'backlog' | 'todo' | 'running' | 'review' | 'done',
    extra?: Record<string, unknown>,
  ) => string;
  dispatchTask: (boardId: string, taskId: string, description: string) => string;
  moveTask: (boardId: string, taskId: string, targetColumnId: string) => string;
  removeTask: (boardId: string, taskId: string) => string;
}

export const useKanbanStore = create<KanbanState>()((set, get) => ({
  boards: [],
  deletedBoardIds: new Set<string>(),
  boardTotal: 0,
  activeBoardTotal: 0,
  orphanedBoardTotal: 0,
  activeBoardId: null,
  activeBoard: null,
  loading: false,
  lastOutboundAction: null,
  lastOutboundBoardId: null,
  error: null,
  queueHealth: null,
  supervisorSnapshot: null,
  workbench: null,
  verificationActivity: {},
  boardHistory: [],
  fetchBoardHistory: (boardId) => {
    get().sendKanban('kanban.board.history', { boardId });
  },
  setLoading: (loading) => set({ loading }),
  sendKanban: (type, payload) => {
    rememberTaskReplyBoard(type, payload);
    set({
      loading: true,
      lastOutboundAction: type,
      lastOutboundBoardId: typeof payload?.boardId === 'string' ? payload.boardId : null,
    });
    return type;
  },
  transitionTask: (_boardId, _taskId, _to, _extra) => {
    const action = 'kanban.task.transition';
    set({ loading: true, lastOutboundAction: action, lastOutboundBoardId: _boardId });
    return action;
  },
  dispatchTask: (_boardId, _taskId, _description) => {
    const action = 'kanban.task.dispatch';
    set({ loading: true, lastOutboundAction: action, lastOutboundBoardId: _boardId });
    return action;
  },
  moveTask: (_boardId, _taskId, _targetColumnId) => {
    const action = 'kanban.task.move';
    set({ loading: true, lastOutboundAction: action, lastOutboundBoardId: _boardId });
    return action;
  },
  removeTask: (_boardId, _taskId) => {
    const action = 'kanban.task.remove';
    set({ loading: true, lastOutboundAction: action, lastOutboundBoardId: _boardId });
    return action;
  },
  // verificationActivity is per-board ephemera like queueHealth /
  // supervisorSnapshot: without clearing it here, spinners for a board the
  // user left survived the switch and accumulated as ghosts (their
  // verification_completed may never arrive once the board is inactive).
  setActiveBoardId: (id) =>
    set((state) => ({
      activeBoardId: id,
      activeBoard: id !== null && state.activeBoard?.id === id ? state.activeBoard : null,
      queueHealth: null,
      supervisorSnapshot: null,
      verificationActivity: {},
      boardHistory: [],
    })),
  setError: (error) => set({ error }),
  setQueueHealth: (health) => set({ queueHealth: health }),
  handleResult: (type, payload) => {
    const replyBoardId = BARE_TASK_REPLY_TYPES.has(type) ? takeTaskReplyBoard(payload) : undefined;
    if (
      type === 'kanban.task.verification_completed' ||
      type === 'kanban.task.verification_started'
    ) {
      const ref = payload.data as { boardId?: string; taskId?: string } | undefined;
      const taskId = isTaskEnvelope(payload.data) ? payload.data.task.id : ref?.taskId;
      const selected = get().activeBoardId;
      if (type === 'kanban.task.verification_completed' && ref?.boardId && taskId) {
        const verificationActivity = { ...get().verificationActivity };
        delete verificationActivity[`${ref.boardId}:${taskId}`];
        set({ verificationActivity });
      }
      if (selected && ref?.boardId && ref.boardId !== selected) return;
    }
    // A reconnect can miss the delete broadcast. Only the exact get-route
    // not-found response proves absence; a timeout or partial page does not.
    if (type === 'kanban.get' && payload.success === false && typeof payload.error === 'string') {
      const id = /^Board not found: (.+)$/.exec(payload.error)?.[1];
      // A switch and a list refresh can both overtake this reply. Remember
      // the missing ID even off-page, and settle the load on every retry.
      if (id) {
        set((state) => withoutBoard(state, id, type));
        return;
      }
    }
    if (!payload.success) {
      set({ loading: false, error: payload.error ?? 'Kanban request failed' });
      return;
    }
    const data = payload.data;
    const incomingBoard = isBoardEnvelope(data) ? data.board : isBoard(data) ? data : null;
    const currentBoard = get().activeBoard;
    const creating =
      type === 'kanban.create' || type === 'kanban.duplicate' || type === 'kanban.generate';
    if (incomingBoard && !creating && get().deletedBoardIds.has(incomingBoard.id)) {
      if (get().lastOutboundBoardId === incomingBoard.id) set({ loading: false });
      return;
    }
    if (
      incomingBoard &&
      currentBoard?.id === incomingBoard.id &&
      currentBoard.revision !== undefined &&
      incomingBoard.revision !== undefined &&
      incomingBoard.revision < currentBoard.revision
    ) {
      set({ loading: false, error: null });
      return;
    }
    if ((type === 'kanban.supervisor.status' || type === 'kanban.supervisor.audit') && data) {
      const snap = data as KanbanSupervisorSnapshot;
      set((state) =>
        typeof snap.boardId === 'string' && state.activeBoardId !== snap.boardId
          ? { loading: false, error: null }
          : { supervisorSnapshot: snap, loading: false, error: null },
      );
      return;
    }
    if (type === 'kanban.health' && payload.data) {
      const health = payload.data as KanbanQueueHealth;
      set((state) =>
        Array.isArray(health.boardIds) &&
        (!state.activeBoardId || !health.boardIds.includes(state.activeBoardId))
          ? { loading: false, error: null }
          : { queueHealth: health, loading: false, error: null },
      );
      return;
    }
    if (type === 'kanban.workbench' && payload.data) {
      set({ workbench: payload.data as KanbanWorkbenchSnapshot, loading: false, error: null });
      return;
    }
    if (type === 'kanban.list') {
      const paged = isBoardPage(data) ? data : null;
      const items = paged?.items ?? (Array.isArray(data) ? (data as KanbanBoardSummary[]) : []);
      const deleted = get().deletedBoardIds;
      const boards = items.filter((board) => !deleted.has(board.id));
      const excluded = items.length - boards.length;
      const excludedActive = excluded
        ? items.filter((board) => deleted.has(board.id) && isActiveSummary(board)).length
        : 0;
      const active = boards.filter(isActiveSummary).length;
      set({
        boards,
        boardTotal: paged ? Math.max(0, paged.total - excluded) : boards.length,
        activeBoardTotal:
          paged?.activeTotal === undefined
            ? active
            : Math.max(0, paged.activeTotal - excludedActive),
        orphanedBoardTotal:
          paged?.orphanedTotal === undefined
            ? boards.length - active
            : Math.max(0, paged.orphanedTotal - (excluded - excludedActive)),
        loading: false,
        error: null,
      });
      return;
    }
    if (type === 'kanban.delete') {
      const result = data as { removed?: boolean; boardId?: string } | null;
      const id = result?.boardId ?? get().activeBoardId;
      if (result?.removed === true && typeof id === 'string' && id) {
        set((state) => withoutBoard(state, id, type));
      } else {
        set({ loading: false, error: null });
      }
      return;
    }
    if (type === 'kanban.task.remove') {
      const result = data as {
        removed?: boolean;
        boardId?: string;
        taskId?: string;
        board?: unknown;
      } | null;
      set((state) => {
        const board = isBoard(result?.board) ? result.board : null;
        if (board && state.activeBoardId === board.id) {
          const remainingIds = new Set(board.tasks.map((task) => task.id));
          const verificationActivity = Object.fromEntries(
            Object.entries(state.verificationActivity).filter(([key]) => {
              if (!key.startsWith(`${board.id}:`)) return true;
              const taskId = key.slice(board.id.length + 1);
              if (result?.taskId && taskId === result.taskId) return false;
              return remainingIds.has(taskId);
            }),
          );
          return {
            boards: upsertSummary(state.boards, summarize(board)),
            activeBoard: board,
            verificationActivity,
            loading: false,
            error: null,
          };
        }
        const boardId = result?.boardId;
        const taskId = result?.taskId;
        const targetBoardId = boardId ?? state.activeBoard?.id ?? state.activeBoardId;
        const verificationActivity =
          result?.removed === true && taskId && targetBoardId
            ? Object.fromEntries(
                Object.entries(state.verificationActivity).filter(
                  ([key]) => key !== `${targetBoardId}:${taskId}`,
                ),
              )
            : state.verificationActivity;
        const activeBoard =
          result?.removed === true &&
          taskId &&
          state.activeBoard &&
          (!boardId || state.activeBoard.id === boardId)
            ? {
                ...state.activeBoard,
                tasks: state.activeBoard.tasks.filter((task) => task.id !== taskId),
              }
            : state.activeBoard;
        return {
          activeBoard,
          boards: activeBoard ? upsertSummary(state.boards, summarize(activeBoard)) : state.boards,
          verificationActivity,
          loading: false,
          error: null,
        };
      });
      return;
    }
    if (type === 'kanban.board.history') {
      // Board history is an array of KanbanBoardHistoryEntry; store it so the
      // history panel can render the board's lifecycle.
      set((state) => {
        if (!Array.isArray(data)) return { loading: false, error: null };
        const entries = data as KanbanBoardHistoryEntry[];
        const mismatched = entries.some(
          (entry) => typeof entry?.boardId === 'string' && entry.boardId !== state.activeBoardId,
        );
        if (mismatched) return { loading: false, error: null };
        return { boardHistory: entries, loading: false, error: null };
      });
      return;
    }
    if (type === 'kanban.task.verification_started') {
      // Ephemeral spinner state; the payload has no task envelope (and no
      // title), so an explicit branch is required — the catch-all would
      // otherwise swallow it.
      const ref = data as { boardId?: string; taskId?: string } | null;
      if (ref?.boardId && ref.taskId) {
        const key = `${ref.boardId}:${ref.taskId}`;
        set((state) => {
          // TTL prune: verification_completed is the ONLY removal event, so
          // a failed/cancelled verification (whose completion never fires)
          // left its spinner forever. Sweep stale entries whenever a new
          // verification starts — no timer needed, and a spinner older than
          // the TTL is a ghost by definition.
          const now = Date.now();
          const verificationActivity = Object.fromEntries(
            Object.entries(state.verificationActivity).filter(
              ([, value]) => now - value.startedAt < VERIFICATION_SPINNER_TTL_MS,
            ),
          );
          verificationActivity[key] = { startedAt: now };
          return { verificationActivity, loading: false, error: null };
        });
      }
      return;
    }
    // Neither the direct verification reply nor its broadcast creates a task.
    // A removal can overtake both while the verifier is running.
    if (
      (type === 'kanban.task.verify' || type === 'kanban.task.verification_completed') &&
      isTaskEnvelope(data) &&
      !currentBoard?.tasks.some((task) => task.id === data.task.id)
    ) {
      set({ loading: false });
      return;
    }
    if (isBoardEnvelope(data)) {
      const board = data.board;
      set((state) => ({
        ...upsertSummaryWithTotals(state, summarize(board), false),
        activeBoard: state.activeBoardId === board.id ? board : state.activeBoard,
        loading: false,
        error: null,
      }));
      return;
    }
    if (isTaskEnvelope(data)) {
      set((state) => {
        if (state.activeBoard && state.activeBoard.id === data.boardId) {
          const activeBoard = upsertTask(state.activeBoard, data.task);
          return {
            boards: upsertSummary(state.boards, summarize(activeBoard)),
            activeBoard,
            loading: false,
            error: null,
          };
        }
        return { loading: false, error: null };
      });
      return;
    }
    if (isBoard(data)) {
      const summary = summarize(data);
      // Only an operation that creates a board should select it. Replies to
      // edits/moves can arrive after the user has selected a different board.
      if (!creating) {
        set((state) => ({
          ...upsertSummaryWithTotals(state, summary, false),
          activeBoard: state.activeBoardId === data.id ? data : state.activeBoard,
          loading: false,
          error: null,
        }));
        return;
      }
      set((state) => {
        const switched = state.activeBoardId !== data.id;
        const deletedBoardIds = new Set(state.deletedBoardIds);
        deletedBoardIds.delete(data.id);
        return {
          ...upsertSummaryWithTotals(state, summary, true),
          deletedBoardIds,
          activeBoardId: data.id,
          activeBoard: data,
          queueHealth: switched ? null : state.queueHealth,
          supervisorSnapshot: switched ? null : state.supervisorSnapshot,
          verificationActivity: switched ? {} : state.verificationActivity,
          boardHistory: switched ? [] : state.boardHistory,
          loading: false,
          error: null,
        };
      });
      return;
    }
    if (isTask(data)) {
      set((state) => ({
        ...(state.activeBoard &&
        state.activeBoard.id === state.activeBoardId &&
        (replyBoardId === undefined || replyBoardId === state.activeBoardId)
          ? (() => {
              const activeBoard = upsertTask(state.activeBoard, data);
              return {
                activeBoard,
                boards: upsertSummary(state.boards, summarize(activeBoard)),
              };
            })()
          : { activeBoard: state.activeBoard }),
        loading: false,
        error: null,
      }));
      return;
    }
    if (type.startsWith('kanban.column.') && Array.isArray(data) && data.every(isColumn)) {
      set((state) => ({
        ...(state.activeBoard && state.activeBoard.id === state.activeBoardId
          ? (() => {
              const activeBoard = { ...state.activeBoard, columns: data };
              return {
                activeBoard,
                boards: upsertSummary(state.boards, summarize(activeBoard)),
              };
            })()
          : { activeBoard: state.activeBoard }),
        loading: false,
        error: null,
      }));
      return;
    }
    set({ loading: false, error: null });
  },
}));

function withoutBoard(
  state: KanbanState,
  id: string,
  source: 'kanban.get' | 'kanban.delete',
): Partial<KanbanState> {
  const summary = state.boards.find((board) => board.id === id);
  const selected = state.activeBoardId === id;
  const alreadyDeleted = state.deletedBoardIds.has(id);
  // Only an explicit deletion reports a change to the off-page total.
  // A missing read may be confirming a deletion the list already reflects.
  const counted =
    !alreadyDeleted &&
    (summary || (source === 'kanban.delete' && state.boardTotal > state.boards.length));
  // An open board that is not on this page of the list still says which total it left.
  const counts =
    summary ?? (counted && state.activeBoard?.id === id ? summarize(state.activeBoard) : undefined);
  const active = counts && isActiveSummary(counts);
  return {
    deletedBoardIds: alreadyDeleted
      ? state.deletedBoardIds
      : new Set(state.deletedBoardIds).add(id),
    boards: summary ? state.boards.filter((board) => board.id !== id) : state.boards,
    boardTotal: counted ? Math.max(0, state.boardTotal - 1) : state.boardTotal,
    activeBoardTotal: active ? Math.max(0, state.activeBoardTotal - 1) : state.activeBoardTotal,
    orphanedBoardTotal:
      active === false ? Math.max(0, state.orphanedBoardTotal - 1) : state.orphanedBoardTotal,
    activeBoardId: selected ? null : state.activeBoardId,
    activeBoard: state.activeBoard?.id === id ? null : state.activeBoard,
    queueHealth: selected ? null : state.queueHealth,
    supervisorSnapshot: selected ? null : state.supervisorSnapshot,
    verificationActivity: Object.fromEntries(
      Object.entries(state.verificationActivity).filter(([key]) => !key.startsWith(`${id}:`)),
    ),
    boardHistory: selected ? [] : state.boardHistory,
    // A reply for a deleted board must not settle a newer board's request.
    loading:
      state.loading && state.lastOutboundBoardId !== null && state.lastOutboundBoardId !== id,
    error: selected ? null : state.error,
  };
}

function isBoard(value: unknown): value is KanbanBoard {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    Array.isArray((value as KanbanBoard).columns) &&
    Array.isArray((value as KanbanBoard).tasks)
  );
}

function isTask(value: unknown): value is KanbanTask {
  return (
    Boolean(value) && typeof value === 'object' && typeof (value as KanbanTask).title === 'string'
  );
}

function isTaskEnvelope(value: unknown): value is { boardId: string; task: KanbanTask } {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as { boardId?: unknown }).boardId === 'string' &&
    isTask((value as { task?: unknown }).task)
  );
}

function isBoardEnvelope(value: unknown): value is { board: KanbanBoard } {
  return (
    Boolean(value) && typeof value === 'object' && isBoard((value as { board?: unknown }).board)
  );
}

interface KanbanBoardPage {
  items: KanbanBoardSummary[];
  total: number;
  activeTotal?: number | undefined;
  orphanedTotal?: number | undefined;
}

function isBoardPage(value: unknown): value is KanbanBoardPage {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    Array.isArray((value as KanbanBoardPage).items) &&
    typeof (value as KanbanBoardPage).total === 'number'
  );
}

// Fallback totals reuse the shared board-active predicate. The store runs
// outside React and doesn't know the live session ids, so it passes an
// empty list — presence-only, but the DEFINITION stays single-sourced with
// `KanbanView`'s list split instead of forking a narrower copy here.
function isActiveSummary(board: KanbanBoardSummary): boolean {
  return isKanbanBoardActive(board, []);
}

function isColumn(value: unknown): value is KanbanColumn {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as KanbanColumn).id === 'string' &&
    typeof (value as KanbanColumn).title === 'string' &&
    typeof (value as KanbanColumn).order === 'number'
  );
}

function summarize(board: KanbanBoard): KanbanBoardSummary {
  return {
    id: board.id,
    title: board.title,
    description: board.description,
    tags: board.tags,
    presence: board.presence,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt,
    columnCount: board.columns.length,
    taskCount: board.tasks.length,
    completedTaskCount: board.tasks.filter((task) => task.status === 'completed').length,
  };
}

function upsertSummary(
  boards: KanbanBoardSummary[],
  summary: KanbanBoardSummary,
): KanbanBoardSummary[] {
  const next = boards.filter((board) => board.id !== summary.id);
  return [summary, ...next].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function upsertSummaryWithTotals(
  state: Pick<KanbanState, 'boards' | 'boardTotal' | 'activeBoardTotal' | 'orphanedBoardTotal'>,
  summary: KanbanBoardSummary,
  isCreated: boolean,
): Pick<KanbanState, 'boards' | 'boardTotal' | 'activeBoardTotal' | 'orphanedBoardTotal'> {
  const prev = state.boards.find((board) => board.id === summary.id);
  const boards = upsertSummary(state.boards, summary);
  const nextActive = isActiveSummary(summary);
  if (prev) {
    const prevActive = isActiveSummary(prev);
    if (prevActive === nextActive) {
      return {
        boards,
        boardTotal: state.boardTotal,
        activeBoardTotal: state.activeBoardTotal,
        orphanedBoardTotal: state.orphanedBoardTotal,
      };
    }
    return {
      boards,
      boardTotal: state.boardTotal,
      activeBoardTotal: nextActive
        ? state.activeBoardTotal + 1
        : Math.max(0, state.activeBoardTotal - 1),
      orphanedBoardTotal: nextActive
        ? Math.max(0, state.orphanedBoardTotal - 1)
        : state.orphanedBoardTotal + 1,
    };
  }
  if (isCreated || state.boardTotal < boards.length) {
    return {
      boards,
      boardTotal: state.boardTotal + 1,
      activeBoardTotal: nextActive ? state.activeBoardTotal + 1 : state.activeBoardTotal,
      orphanedBoardTotal: nextActive ? state.orphanedBoardTotal : state.orphanedBoardTotal + 1,
    };
  }
  return {
    boards,
    boardTotal: state.boardTotal,
    activeBoardTotal: state.activeBoardTotal,
    orphanedBoardTotal: state.orphanedBoardTotal,
  };
}

function upsertTask(board: KanbanBoard, task: KanbanTask): KanbanBoard {
  const current = board.tasks.find((candidate) => candidate.id === task.id);
  if (current && Date.parse(task.updatedAt) < Date.parse(current.updatedAt)) return board;
  const tasks = board.tasks.some((candidate) => candidate.id === task.id)
    ? board.tasks.map((candidate) => (candidate.id === task.id ? task : candidate))
    : [...board.tasks, task];
  return { ...board, tasks };
}

/** Clears every board, the selection and per-board state, for an application switching projects. */
export function resetKanbanStore(): void {
  taskReplyBoards.clear();
  useKanbanStore.setState({
    deletedBoardIds: new Set<string>(),
    boards: [],
    boardTotal: 0,
    activeBoardTotal: 0,
    orphanedBoardTotal: 0,
    activeBoardId: null,
    activeBoard: null,
    loading: false,
    lastOutboundAction: null,
    lastOutboundBoardId: null,
    error: null,
    queueHealth: null,
    supervisorSnapshot: null,
    workbench: null,
    verificationActivity: {},
    boardHistory: [],
  });
}
