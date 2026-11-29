import { record } from './engine-values';
import type { ActivityRow } from './session-activity-model';

/** A file the conversation's tool calls touched, folded across calls. */
export interface TouchedFile {
  path: string;
  /** Operations seen on it (read, edit, write, …), in first-seen order. */
  operations: string[];
  calls: number;
  failed: number;
  lastAt?: number;
}

/** Tools whose `path` input names one file (not a search root). */
const FILE_TOOL =
  /^(read|edit|multi_?edit|write|create|delete|patch|apply_patch|notebook_?edit|view)$/i;

function callFiles(row: ActivityRow): Array<{ path: string; operation: string }> {
  if (row.files.length) return row.files;
  const path = record(row.input)['path'];
  return typeof path === 'string' && path.trim() && FILE_TOOL.test(row.title)
    ? [{ path: path.trim(), operation: row.title.toLowerCase() }]
    : [];
}

/** Files touched in the loaded activity, most recently used first. */
export function touchedFiles(rows: readonly ActivityRow[]): TouchedFile[] {
  const files = new Map<string, TouchedFile>();
  for (const row of rows) {
    if (row.kind !== 'tool') continue;
    for (const { path, operation } of callFiles(row)) {
      const file = files.get(path) ?? { path, operations: [], calls: 0, failed: 0 };
      file.calls += 1;
      if (row.status === 'failed') file.failed += 1;
      if (!file.operations.includes(operation)) file.operations.push(operation);
      const at = row.finishedAt ?? row.at;
      if (at !== undefined && (file.lastAt === undefined || at > file.lastAt)) file.lastAt = at;
      files.set(path, file);
    }
  }
  return [...files.values()].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0) || b.calls - a.calls);
}

/** The loaded activity's tool calls, newest first. */
export function recentToolCalls(rows: readonly ActivityRow[], limit = 50): ActivityRow[] {
  return rows
    .filter((row) => row.kind === 'tool')
    .slice(-limit)
    .reverse();
}

/** Failed and still-running calls per display name, within the loaded activity. */
export function toolOutcomes(rows: readonly ActivityRow[]) {
  const failed = new Map<string, number>();
  const running = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== 'tool') continue;
    if (row.status === 'failed') failed.set(row.title, (failed.get(row.title) ?? 0) + 1);
    if (row.status === 'running') running.set(row.title, (running.get(row.title) ?? 0) + 1);
  }
  return { failed, running };
}

/** Calls per agent in the loaded activity; the leader's own (unnamed) calls are left out. */
export function callsByAgent(rows: readonly ActivityRow[]) {
  const agents = new Map<string, { calls: number; failed: number }>();
  for (const row of rows) {
    if (row.kind !== 'tool' || !row.agent) continue;
    const agent = agents.get(row.agent) ?? { calls: 0, failed: 0 };
    agent.calls += 1;
    if (row.status === 'failed') agent.failed += 1;
    agents.set(row.agent, agent);
  }
  return [...agents]
    .map(([name, value]) => ({ name, ...value }))
    .sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name));
}

/** A path split for display: the file name and the folder it sits in. */
export function splitPath(path: string): { name: string; folder: string } {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return index < 0
    ? { name: path, folder: '' }
    : { name: path.slice(index + 1), folder: path.slice(0, index) };
}
