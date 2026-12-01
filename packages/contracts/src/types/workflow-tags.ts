/** Workflow tag syntax shared by terminal and browser composers. */
export const WORKFLOW_TAGS = [':subagents:', ':solo:', ':plan:', ':kanban:'] as const;

export type WorkflowTag = (typeof WORKFLOW_TAGS)[number];

const workflowToken = `(?:${WORKFLOW_TAGS.join('|')})`;
const trailingWorkflowTags = new RegExp(`(?:^|\\s)(${workflowToken}(?:\\s+${workflowToken})*)$`);

function isWorkflowTag(value: string): value is WorkflowTag {
  return WORKFLOW_TAGS.some((tag) => tag === value);
}

function oppositeAgentTag(tag: WorkflowTag | undefined): WorkflowTag | undefined {
  if (tag === ':solo:') return ':subagents:';
  if (tag === ':subagents:') return ':solo:';
  return undefined;
}

function insideCodeFence(text: string): boolean {
  let open = '';
  for (const match of text.matchAll(/^ {0,3}(`{3,}|~{3,})([^\n]*)$/gm)) {
    const fence = match[1] ?? '';
    if (!open) open = fence;
    else if (fence.startsWith(open) && !match[2]?.trim()) open = '';
  }
  return open !== '';
}

function acceptsWorkflowTags(draft: string, lineStart: number): boolean {
  const line = draft.slice(lineStart);
  return (
    !/^\s*\/(?!\/)/.test(draft) &&
    !/^(?: {4}|\t| {0,3}(?:>|`{3,}|~{3,}))/.test(line) &&
    (line.match(/`/g)?.length ?? 0) % 2 === 0 &&
    !insideCodeFence(draft.slice(0, lineStart))
  );
}

function splitWorkflowTags(draft: string): { body: string; tags: WorkflowTag[] } {
  const trimmed = draft.trimEnd();
  const lineStart = trimmed.lastIndexOf('\n') + 1;
  const suffix = trailingWorkflowTags.exec(trimmed.slice(lineStart));
  if (!suffix?.[1] || !acceptsWorkflowTags(trimmed, lineStart)) return { body: draft, tags: [] };
  const tokens = suffix[1].split(/\s+/).filter(isWorkflowTag);
  const lastAgentTag = tokens.findLast((tag) => tag === ':solo:' || tag === ':subagents:');
  const opposite = oppositeAgentTag(lastAgentTag);
  return {
    body: trimmed.slice(0, lineStart + suffix.index).trimEnd(),
    tags: [...new Set(tokens.filter((tag) => tag !== opposite))],
  };
}

export function draftWorkflowTags(draft: string): readonly WorkflowTag[] {
  return splitWorkflowTags(draft).tags;
}

export function workflowDraftTextEnd(draft: string): number {
  return splitWorkflowTags(draft).body.length;
}

function joinWorkflowDraft(body: string, tags: readonly WorkflowTag[]): string {
  return tags.length ? [body.trimEnd(), tags.join(' ')].filter(Boolean).join('\n\n') : body;
}

export function normalizeWorkflowDraft(draft: string): string {
  const { body, tags } = splitWorkflowTags(draft);
  return joinWorkflowDraft(body, tags);
}

export function appendWorkflowDraftContext(draft: string, context: string): string {
  const { body, tags } = splitWorkflowTags(draft);
  return joinWorkflowDraft([body, context].filter(Boolean).join('\n\n'), tags);
}

export function preserveWorkflowTags(text: string, original: string): string {
  const { tags } = splitWorkflowTags(original);
  if (!tags.length) return text;
  const merged = joinWorkflowDraft(splitWorkflowTags(text).body, tags);
  // Tags survive only onto a draft that still parses them: a rewritten prompt
  // starting with "/" is a command, and appending tags there strands them as
  // literal text this module's own parser refuses (acceptsWorkflowTags), so
  // the text is kept untouched instead.
  return splitWorkflowTags(merged).tags.length === tags.length ? merged : text;
}

function editWorkflowTag(draft: string, tag: WorkflowTag, toggle: boolean): string {
  const { body, tags } = splitWorkflowTags(draft);
  const opposite = oppositeAgentTag(tag);
  const next = tags.filter((current) => current !== tag && current !== opposite);
  if (!toggle || !tags.includes(tag)) next.push(tag);
  if (!body.trim() && next.length) return `\n\n${next.join(' ')}`;
  return joinWorkflowDraft(body, next);
}

export function toggleWorkflowTag(draft: string, tag: WorkflowTag): string {
  return editWorkflowTag(draft, tag, true);
}

export function detectWorkflowTagCompletion(draft: string, cursor: number) {
  if (cursor < 0 || cursor > draft.length || draft.slice(cursor).trim()) return null;
  const before = draft.slice(0, cursor);
  const fragment = /(?:^|\s)(:[a-z]*)$/i.exec(before)?.[1];
  if (!fragment) return null;
  const lineStart = before.lastIndexOf('\n') + 1;
  if (!acceptsWorkflowTags(before, lineStart)) return null;
  const tags = WORKFLOW_TAGS.filter((tag) => tag.startsWith(fragment.toLowerCase()));
  return tags.length ? { start: cursor - fragment.length, tags } : null;
}

export function insertWorkflowTagCompletion(draft: string, start: number, tag: WorkflowTag) {
  const prefix = draft.slice(0, start).trimEnd();
  const text = `${editWorkflowTag(prefix, tag, false)} `;
  return { text, cursor: text.length };
}
