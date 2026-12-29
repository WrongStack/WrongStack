import { computeLineDiff, diffFromToolInput, parseUnifiedDiff } from '@wrongstack/tools/tool-diff';
import type { ChatMessage } from '@/stores';

export type ToolFamily =
  | 'toolflow'
  | 'web'
  | 'shell'
  | 'git'
  | 'memory'
  | 'plan'
  | 'agent'
  | 'design'
  | 'mcp'
  | 'search'
  | 'edit'
  | 'read'
  | 'other';

const FAMILIES: ReadonlyArray<[RegExp, ToolFamily]> = [
  [/^tool_script$/, 'toolflow'],
  [/^(browser|web|fetch|http|url)/, 'web'],
  [/(bash|shell|terminal|exec|powershell|process)/, 'shell'],
  [/^git|worktree|commit|diff/, 'git'],
  [/(memory|sage|recall|remember|brain)/, 'memory'],
  [/(kanban|todo|task|goal|sdd|board)/, 'plan'],
  [/(delegate|agent|subagent|fleet|mailbox|council|companion)/, 'agent'],
  [/(design|artifact|image|screenshot)/, 'design'],
  [/^mcp|connector/, 'mcp'],
  [/(search|grep|glob|find|codebase|index|symbol|lsp)/, 'search'],
  [/(write|edit|patch|replace|create|delete|move)/, 'edit'],
  [/(read|view|list|file|project_kit)/, 'read'],
];

/** Semantic tool family for timeline node coloring and spectrum strips. */
export function toolFamily(name: string): ToolFamily {
  const key = name.toLowerCase().replace(/[.:/-]+/g, '_');
  return FAMILIES.find(([pattern]) => pattern.test(key))?.[1] ?? 'other';
}

/**
 * Split an MCP tool name (`mcp__github__list_prs` or `mcp:github:list_prs`)
 * into its server badge and short tool name. Returns null for non-MCP tools.
 */
export function parseMcpToolName(name: string): { server: string; tool: string } | null {
  const doubleUnderscore = /^mcp__([^_].*?)__(.+)$/i.exec(name);
  if (doubleUnderscore?.[1] && doubleUnderscore[2]) {
    return { server: doubleUnderscore[1], tool: doubleUnderscore[2] };
  }
  const colon = /^mcp:([^:]+):(.+)$/i.exec(name);
  if (colon?.[1] && colon[2]) {
    return { server: colon[1], tool: colon[2] };
  }
  return null;
}

export type StepVerb =
  | 'searched'
  | 'read'
  | 'edited'
  | 'wrote'
  | 'ran'
  | 'running'
  | 'fetched'
  | 'listed'
  | 'delegated'
  | 'updatedPlan'
  | null;

export function stepVerbFor(name: string, running: boolean): StepVerb {
  const key = name.toLowerCase();
  if (key === 'todo' || key === 'todowrite' || key === 'todo_write') return 'updatedPlan';
  if (/^(grep|glob|search|find|codebase_search|symbol_search)/.test(key)) return 'searched';
  if (key === 'read' || key === 'read_file' || key === 'view') return 'read';
  if (/^(edit|multi_edit|str_replace|edit_file|replace|patch|apply_patch)$/.test(key))
    return 'edited';
  if (key === 'write' || key === 'write_file' || key === 'create_file') return 'wrote';
  if (/^(bash|exec|shell|powershell|terminal)$/.test(key)) return running ? 'running' : 'ran';
  if (/^(fetch|web_fetch|http|http_request|web_search)$/.test(key)) return 'fetched';
  if (key === 'ls' || key === 'list_dir' || key === 'list_files' || key === 'tree') return 'listed';
  if (/^(task|delegate|spawn_agent|agent)$/.test(key)) return 'delegated';
  return null;
}

/** Verbs whose primary target is a file path (splits into muted folder + bright filename). */
export const FILE_VERBS = new Set<StepVerb>(['read', 'edited', 'wrote']);

/** Split a path into its folder prefix and file name ("src/ui/" + "a.ts"). */
export function pathParts(path: string): { folder: string; name: string } {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return index < 0
    ? { folder: '', name: path }
    : { folder: path.slice(0, index + 1), name: path.slice(index + 1) };
}

function asObject(input: unknown): Record<string, unknown> | null {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (trimmed.startsWith('{')) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
    return null;
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  return null;
}

/** Extract file path from tool input when present. */
export function extractFilePath(input: unknown): string | null {
  const obj = asObject(input);
  if (!obj) return null;
  return firstText(obj, ['file_path', 'path', 'file']);
}

function firstText(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = obj[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return null;
}

/** Extract a safe http(s) URL from tool input when present, with a concise host label. */
export function extractHttpUrl(input: unknown): { href: string; label: string } | null {
  const obj = asObject(input);
  if (!obj) return null;
  const trimmed = firstText(obj, ['url', 'href', 'endpoint']);
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
    const label = `${parsed.host}${path}`.slice(0, 48);
    return { href: parsed.toString(), label };
  } catch {
    return null;
  }
}

/** Edits up to this many changed lines show a compact inline diff under the row. */
export const INLINE_DIFF_MAX_LINES = 14;

export interface ToolDiffSummary {
  added: number;
  removed: number;
  path: string | null;
  inlineDiff?: { removed: string[]; added: string[] } | undefined;
}

/**
 * Compute +added / -removed line counts and an optional compact inline diff
 * preview for edit/write/patch calls.
 */
export function extractDiffSummary(
  toolName: string | undefined,
  toolInput: unknown,
): ToolDiffSummary | null {
  const diff = diffFromToolInput(toolName, toolInput);
  if (!diff) return null;

  const path = extractFilePath(toolInput);
  const rows =
    diff.mode === 'unified'
      ? parseUnifiedDiff(diff.patchText)
      : computeLineDiff(diff.oldText, diff.newText);
  if (!rows) return null;

  const addedLines: string[] = [];
  const removedLines: string[] = [];
  for (const row of rows) {
    if (row.kind === 'add') addedLines.push(row.text);
    else if (row.kind === 'del') removedLines.push(row.text);
  }
  if (addedLines.length === 0 && removedLines.length === 0) return null;

  const isEdit =
    !!toolName && /^(edit|multi_edit|str_replace|edit_file|patch|apply_patch)$/i.test(toolName);
  const inlineDiff =
    isEdit && addedLines.length + removedLines.length <= INLINE_DIFF_MAX_LINES
      ? { removed: removedLines, added: addedLines }
      : undefined;

  return {
    added: addedLines.length,
    removed: removedLines.length,
    path,
    inlineDiff,
  };
}

export interface PlanItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed';
}

/** Extract checklist items from a `todo` tool call input. */
export function extractTodoPlan(toolName: string | undefined, toolInput: unknown): PlanItem[] {
  if (!toolName || !/^(todo|todowrite|todo_write)$/i.test(toolName)) return [];
  const obj = asObject(toolInput);
  const todos = obj?.['todos'];
  if (!Array.isArray(todos)) return [];
  const items: PlanItem[] = [];
  for (let i = 0; i < todos.length; i++) {
    const raw = todos[i] as Record<string, unknown> | null;
    const content = typeof raw?.['content'] === 'string' ? raw['content'].trim() : '';
    if (!content) continue;
    const status = raw?.['status'];
    items.push({
      id: typeof raw?.['id'] === 'string' && raw['id'] ? raw['id'] : String(i),
      content,
      status:
        status === 'completed' || status === 'in_progress'
          ? status
          : ('pending' as PlanItem['status']),
    });
  }
  return items;
}

/**
 * Extract readable error lines for a failed call without opening it.
 * For shell commands (`fromEnd = true`), the actual error is usually at the end
 * after build banners/progress output.
 */
export function errorExcerpt(output: string | undefined, lines = 3, fromEnd = false): string {
  if (!output || !(lines >= 1)) return '';
  const all = output
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim());
  const kept = fromEnd ? all.slice(-lines) : all.slice(0, lines);
  return kept
    .map((line) => {
      if (line.length <= 200) return line;
      const last = line.charCodeAt(198);
      return `${line.slice(0, last >= 0xd800 && last <= 0xdbff ? 198 : 199)}…`;
    })
    .join('\n');
}

export type LookupVerb = 'read' | 'searched' | 'listed';
const FOLDABLE_VERBS = new Set<StepVerb>(['read', 'searched', 'listed']);

export type TimelineItem =
  | { kind: 'tool'; message: ChatMessage }
  | { kind: 'lookup-group'; id: string; verb: LookupVerb; messages: ChatMessage[] };

function isFoldableLookup(message: ChatMessage): LookupVerb | null {
  // Never fold running or failed calls — they need immediate visibility.
  if (message.toolResult === undefined || message.isError) return null;
  const verb = stepVerbFor(message.toolName ?? '', false);
  return verb && FOLDABLE_VERBS.has(verb) ? (verb as LookupVerb) : null;
}

/**
 * Fold consecutive finished read / search / list calls into a single compact
 * timeline row so a turn that reads 6 files shows "Read 6 files" with file chips
 * instead of 6 identical rows.
 */
export function groupConsecutiveLookups(
  messages: readonly ChatMessage[],
  fold = true,
): TimelineItem[] {
  if (!fold) return messages.map((message) => ({ kind: 'tool', message }));
  const items: TimelineItem[] = [];
  let run: ChatMessage[] = [];
  let runVerb: LookupVerb | null = null;

  const flush = () => {
    const first = run[0];
    if (run.length > 1 && first && runVerb) {
      items.push({ kind: 'lookup-group', id: first.id, verb: runVerb, messages: run });
    } else if (first) {
      items.push({ kind: 'tool', message: first });
    }
    run = [];
    runVerb = null;
  };

  for (const message of messages) {
    const verb = isFoldableLookup(message);
    if (verb && (!runVerb || runVerb === verb)) {
      run.push(message);
      runVerb = verb;
      continue;
    }
    flush();
    if (verb) {
      run.push(message);
      runVerb = verb;
    } else {
      items.push({ kind: 'tool', message });
    }
  }
  flush();
  return items;
}

export interface ChangedFileSummary {
  path: string;
  added: number;
  removed: number;
}

/**
 * Collect files modified by succeeded edit/write/patch calls in first-change
 * order, aggregating added/removed line counts per file.
 */
export function changedFilesFromTools(messages: readonly ChatMessage[]): ChangedFileSummary[] {
  const files = new Map<string, ChangedFileSummary>();
  for (const message of messages) {
    if (message.toolResult === undefined || message.isError) continue;
    const verb = stepVerbFor(message.toolName ?? '', false);
    if (verb !== 'edited' && verb !== 'wrote') continue;
    const diff = extractDiffSummary(message.toolName, message.toolInput);
    const inputRec = asObject(message.toolInput);
    const rawFiles = Array.isArray(inputRec?.['files'])
      ? inputRec['files'].filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      : [];
    if (rawFiles.length > 0) {
      for (const filePath of rawFiles) {
        const existing = files.get(filePath) ?? { path: filePath, added: 0, removed: 0 };
        if (diff?.path === filePath) {
          existing.added += diff.added;
          existing.removed += diff.removed;
        }
        files.set(filePath, existing);
      }
      continue;
    }
    const path = diff?.path ?? extractFilePath(message.toolInput);
    if (!path) continue;
    const existing = files.get(path) ?? { path, added: 0, removed: 0 };
    existing.added += diff?.added ?? 0;
    existing.removed += diff?.removed ?? 0;
    files.set(path, existing);
  }
  return [...files.values()];
}
