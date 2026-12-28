import type { DatabaseSync } from 'node:sqlite';
import type { MergeResult, Portable, RecordAdapter } from '@wrongstack/persistence';
import { normalizeBoard } from '../storage.js';
import type { KanbanBoard, KanbanColumn, KanbanNote, KanbanTask } from '../types.js';

// ADR-61e8d248 §4: portable Kanban entities are the board scaffolding
// (title/description/columns) and per-task records `boardId::taskId`. Notes
// merge by unique id; ordinals, leases, companion epochs, verification
// evidence and dispatch authority stay local. Only project-kind boards sync.
const SEPARATOR = '::';
const MAX_BOARD_TITLE = 300;
const MAX_TASK_TEXT = 8 * 1024;
const MAX_TASKS_PER_BOARD = 10_000;

export interface KanbanRecordHost {
  db: DatabaseSync;
  /** Normalized board-row write inside the caller's transaction. */
  writeBoardRow(board: KanbanBoard): void;
}

/** Owner capture DDL. Installed with the journal inside the owner's transaction. */
export const KANBAN_RECORD_CAPTURE = `
CREATE TRIGGER IF NOT EXISTS kanban_ps_insert AFTER INSERT ON kanban_boards
WHEN (SELECT muted FROM ps_binding)=0 AND json_valid(new.payload)
  AND json_extract(new.payload,'$.kind')='project'
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(new.id, NULL, new.payload);
END;
CREATE TRIGGER IF NOT EXISTS kanban_ps_update AFTER UPDATE ON kanban_boards
WHEN (SELECT muted FROM ps_binding)=0 AND json_valid(new.payload) AND json_valid(old.payload)
  AND json_extract(new.payload,'$.kind')='project'
  AND json_extract(old.payload,'$.kind')='project'
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(new.id, old.payload, new.payload);
END;
CREATE TRIGGER IF NOT EXISTS kanban_ps_delete AFTER DELETE ON kanban_boards
WHEN (SELECT muted FROM ps_binding)=0 AND json_valid(old.payload)
  AND json_extract(old.payload,'$.kind')='project'
BEGIN
  INSERT INTO ps_changes(id, before_json, after_json) VALUES(old.id, old.payload, NULL);
END;`;

const boardEntity = (boardId: string) => boardId;
const taskEntity = (boardId: string, taskId: string) => `${boardId}${SEPARATOR}${taskId}`;
const splitEntity = (entity: string): { boardId: string; taskId?: string } => {
  const index = entity.indexOf(SEPARATOR);
  if (index < 0) return { boardId: entity };
  return { boardId: entity.slice(0, index), taskId: entity.slice(index + SEPARATOR.length) };
};

function columnPortable(column: KanbanColumn): Portable {
  const value: Portable = { id: column.id, title: column.title, order: column.order };
  if (column.description !== undefined) value['description'] = column.description;
  return value;
}

function notePortable(note: KanbanNote): Portable {
  return { id: note.id, content: note.content };
}

function taskPortable(task: KanbanTask): Portable {
  const value: Portable = {
    title: task.title,
    columnId: task.columnId,
    status: task.status,
    priority: task.priority,
    dependsOn: [...(task.dependsOn ?? [])].sort(),
    notes: (task.notes ?? []).map(notePortable),
  };
  if (task.description !== undefined) value['description'] = task.description;
  if (task.type !== undefined) value['type'] = task.type;
  return value;
}

function boardPortable(board: KanbanBoard): Portable {
  const value: Portable = {
    title: board.title,
    columns: board.columns.map(columnPortable),
  };
  if (board.description !== undefined) value['description'] = board.description;
  return value;
}

function columnMemory(value: unknown, existing?: KanbanColumn): KanbanColumn {
  const source = (value ?? {}) as Portable;
  return {
    // Color and WIP limit are not transported; keep this device's values.
    ...existing,
    id: String(source['id']),
    title: String(source['title']),
    order: Number(source['order'] ?? 0),
    description: typeof source['description'] === 'string' ? source['description'] : undefined,
  };
}

function noteMemory(value: unknown, existing?: KanbanNote): KanbanNote {
  const source = (value ?? {}) as Portable;
  return {
    // Author and date are not transported; keep this device's values.
    ...(existing ?? { author: 'sync', createdAt: new Date().toISOString() }),
    id: String(source['id']),
    content: String(source['content'] ?? ''),
  };
}

function taskMemory(
  entityId: string,
  board: KanbanBoard,
  value: Portable,
  existing?: KanbanTask,
): KanbanTask {
  const source = (value ?? {}) as Portable;
  const now = new Date().toISOString();
  const localNotes = new Map(existing?.notes?.map((note) => [note.id, note]));
  const notes = Array.isArray(source['notes'])
    ? (source['notes'] as unknown[]).map((note) =>
        noteMemory(note, localNotes.get(String((note as Portable | null)?.['id']))),
      )
    : [];
  const dependsOn = Array.isArray(source['dependsOn']) ? (source['dependsOn'] as string[]) : [];
  return {
    ...(existing ?? {
      id: splitEntity(entityId).taskId ?? entityId,
      // Local ordinals: the sync never transports order numbers.
      order: Math.max(-1, ...board.tasks.map((task) => task.order ?? 0)) + 1,
      createdAt: now,
    }),
    title: String(source['title'] ?? existing?.title ?? ''),
    columnId: String(source['columnId'] ?? existing?.columnId ?? ''),
    status: (source['status'] as KanbanTask['status']) ?? existing?.status ?? 'pending',
    priority: (source['priority'] as KanbanTask['priority']) ?? existing?.priority ?? 'medium',
    dependsOn,
    notes,
    updatedAt: now,
    // `completedAt` stays local, so a peer's reopening must end the mark bound to it.
    ...(source['status'] !== 'completed' ? { doneByPersonAt: undefined } : {}),
    // Absent means a peer cleared it, as for a board or column description.
    description: typeof source['description'] === 'string' ? source['description'] : undefined,
    type: typeof source['type'] === 'string' ? (source['type'] as KanbanTask['type']) : undefined,
  };
}

function scaffold(boardId: string, value: Portable, existing?: KanbanBoard): KanbanBoard {
  const now = new Date().toISOString();
  const localColumns = new Map(existing?.columns.map((column) => [column.id, column]));
  return normalizeBoard({
    // Everything the record does not carry is local: boundary, completion gate,
    // lifecycle, supervisor and retention must survive a peer's board edit.
    ...existing,
    id: boardId,
    kind: 'project',
    title: String(value['title'] ?? existing?.title ?? ''),
    description: typeof value['description'] === 'string' ? value['description'] : undefined,
    columns: Array.isArray(value['columns'])
      ? (value['columns'] as unknown[]).map((column) =>
          columnMemory(column, localColumns.get(String((column as Portable | null)?.['id']))),
        )
      : (existing?.columns ?? []),
    // Task rows arrive as separate entities; a scaffold replacement keeps them.
    tasks: existing?.tasks ?? [],
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    version: existing?.version ?? 1,
    ...(existing ? { revision: (existing.revision ?? 0) + 1 } : {}),
  });
}

export function kanbanRecordAdapter(host: KanbanRecordHost): RecordAdapter {
  const readRow = (boardId: string): KanbanBoard | undefined => {
    const row = host.db.prepare('SELECT payload FROM kanban_boards WHERE id=?').get(boardId) as
      | { payload: string }
      | undefined;
    if (!row) return undefined;
    try {
      return normalizeBoard(JSON.parse(row.payload) as KanbanBoard);
    } catch {
      return undefined;
    }
  };

  return {
    domain: 'kanban',
    capture: KANBAN_RECORD_CAPTURE,
    // ADR-61e8d248 §2: the enrolling device exports pre-existing project boards.
    seed: `INSERT INTO ps_changes(id, before_json, after_json)
SELECT id, NULL, payload FROM kanban_boards
WHERE json_valid(payload) AND json_extract(payload,'$.kind')='project';`,
    project(id, raw) {
      if (raw === null) return new Map();
      const board = JSON.parse(raw) as KanbanBoard;
      if (board.kind !== 'project') return new Map();
      const entities = new Map<string, Portable>([[boardEntity(id), boardPortable(board)]]);
      for (const task of board.tasks.slice(0, MAX_TASKS_PER_BOARD))
        entities.set(taskEntity(id, task.id), taskPortable(task));
      return entities;
    },
    validate(id, value) {
      const { taskId } = splitEntity(id);
      if (taskId === undefined) {
        if (typeof value['title'] !== 'string' || value['title'].length > MAX_BOARD_TITLE)
          throw new Error(`Record ${id} carries an invalid board title`);
        if (!Array.isArray(value['columns']) || !value['columns'].length)
          throw new Error(`Record ${id} carries no columns`);
        return;
      }
      if (typeof value['title'] !== 'string' || value['title'].length > MAX_TASK_TEXT)
        throw new Error(`Record ${id} carries an invalid task title`);
      if (typeof value['columnId'] !== 'string' || typeof value['status'] !== 'string')
        throw new Error(`Record ${id} carries an invalid column or status`);
      const notes = value['notes'];
      if (
        !Array.isArray(notes) ||
        !notes.every((note) => typeof (note as Portable)['id'] === 'string')
      )
        throw new Error(`Record ${id} carries invalid notes`);
    },
    apply(entityId, merged: MergeResult, _origin: 'merge' | 'resolution') {
      const { boardId, taskId } = splitEntity(entityId);
      const existingBoard = readRow(boardId);
      if (!merged.value) {
        // Tombstone. A missing board already carried its tasks away.
        if (taskId === undefined) {
          host.db.prepare('DELETE FROM kanban_events WHERE board_id=?').run(boardId);
          host.db.prepare('DELETE FROM kanban_boards WHERE id=?').run(boardId);
          return 'applied';
        }
        if (!existingBoard) return 'applied';
        const board = {
          ...existingBoard,
          tasks: existingBoard.tasks.filter((task) => task.id !== taskId),
          updatedAt: new Date().toISOString(),
          revision: (existingBoard.revision ?? 0) + 1,
        };
        host.writeBoardRow(board);
        return 'applied';
      }
      if (taskId === undefined) {
        // Board scaffolding: create or refresh title/description/columns only.
        host.writeBoardRow(scaffold(boardId, merged.value, existingBoard));
        return 'applied';
      }
      // The board was deleted here while a peer still edited its card. ADR-61e8d248
      // §4 sends delete versus edit to review; throwing would roll back the whole
      // cycle and block every later packet from that peer.
      if (!existingBoard) return 'review';
      // A const capture carries the non-null narrowing into the map callback.
      const value = merged.value;
      const existing = existingBoard.tasks.find((task) => task.id === taskId);
      const board = {
        ...existingBoard,
        tasks: existing
          ? existingBoard.tasks.map((task) =>
              task.id === taskId ? taskMemory(entityId, existingBoard, value, existing) : task,
            )
          : [...existingBoard.tasks, taskMemory(entityId, existingBoard, value)],
        updatedAt: new Date().toISOString(),
        revision: (existingBoard.revision ?? 0) + 1,
      };
      host.writeBoardRow(board);
      return 'applied';
    },
  };
}
