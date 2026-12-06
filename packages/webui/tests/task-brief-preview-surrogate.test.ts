/**
 * taskBriefPreview must never split a surrogate pair at the clip boundary:
 * a dangling high surrogate renders as U+FFFD in the agent tab title, the
 * activity brief and the transcript preview. Same back-off contract as
 * truncateDelegateTask (src/lib/delegate-format.ts).
 */
import { describe, expect, it } from 'vitest';
import { taskBriefPreview } from '../src/lib/task-brief-preview';

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe('taskBriefPreview surrogate boundary', () => {
  it('drops the dangling half when an emoji straddles the default 140 limit', () => {
    const out = taskBriefPreview('a'.repeat(139) + '😀' + ' tail');
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('a'.repeat(139) + '…');
  });

  it('keeps the preview well-formed at the 120 brief limit', () => {
    const out = taskBriefPreview('b'.repeat(119) + '😀' + ' tail', 120);
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('b'.repeat(119) + '…');
  });

  it('keeps the preview well-formed at the 180 tab-title limit', () => {
    const out = taskBriefPreview('d'.repeat(179) + '🚀' + ' tail', 180);
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('d'.repeat(179) + '…');
  });

  it('degrades a leading emoji at limit 1 to the ellipsis, not half a glyph', () => {
    const out = taskBriefPreview('😀 rest of the task', 1);
    expect(LONE_SURROGATE.test(out)).toBe(false);
    expect(out).toBe('…');
  });

  it('keeps an emoji whose pair ends exactly at the limit (no over-trim)', () => {
    expect(taskBriefPreview('c'.repeat(138) + '😀' + ' tail')).toBe('c'.repeat(138) + '😀…');
  });

  it('keeps an emoji that fits entirely inside the limit', () => {
    expect(taskBriefPreview('ab😀cd', 4)).toBe('ab😀…');
  });

  it('still clips ASCII at the limit and appends the ellipsis', () => {
    expect(taskBriefPreview('hello world', 5)).toBe('hello…');
  });
});