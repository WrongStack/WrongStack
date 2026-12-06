/** One-line preview length — chimera briefs are multi-KB and must not enter chrome. */
export const TASK_PREVIEW_CHARS = 140;

/** Collapse whitespace and clip so pinned chrome never lays out the full brief. */
export function taskBriefPreview(description: string, maxChars = TASK_PREVIEW_CHARS): string {
  const limit = Number.isFinite(maxChars) ? Math.floor(maxChars) : TASK_PREVIEW_CHARS;
  if (limit <= 0) return '';
  const oneLine = description.replace(/\s+/g, ' ').trim();
  if (oneLine.length <= limit) return oneLine;
  // Never split a surrogate pair: a dangling high surrogate renders as U+FFFD
  // in the tab title / brief. Same back-off as truncateDelegateTask.
  let end = limit;
  if (end > 0) {
    const code = oneLine.charCodeAt(end - 1);
    if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  }
  return `${oneLine.slice(0, end).trimEnd()}…`;
}
