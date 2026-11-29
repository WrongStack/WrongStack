import { describe, expect, it } from 'vitest';
import { classifyZeroTokenReviewFastPath } from '../src/review-fast-path.js';

/**
 * The 0-token review fast path must never swallow a diff that changes code.
 *
 * `git diff` renders an added `++ i;` as `+++ i;` and a removed `-- i;` as
 * `--- i;`. Those are CONTENT lines inside a hunk, not file headers — the same
 * header-pair contract as `countUnifiedDiffLines` (core): only a `--- `/`+++ `
 * PAIR outside a hunk is a header. Treating them as headers cleared `inHunk` and
 * skipped the rest of the hunk, so a diff that added real code after such a line
 * was classified comment/whitespace-only and the automated review was skipped.
 */
const diffFor = (path: string, lines: string[]): { path: string; diff: string } => ({
  path,
  diff: [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    ...lines,
  ].join('\n'),
});

const commentOnly = diffFor('src/service.ts', [
  '@@ -1,2 +1,2 @@',
  '-// old note',
  '+// new note',
  ' export const keep = 1;',
]);

const addsPreIncrement = diffFor('src/service.ts', [
  '@@ -1,3 +1,4 @@',
  '-// old note',
  '+// new note',
  '+++ i;',
  '+const liveKey = "sk_live_hardcoded";',
  ' export const keep = 1;',
]);

const removesPreDecrement = diffFor('src/service.ts', [
  '@@ -1,3 +1,3 @@',
  '+// new note',
  '--- i;',
  '+const liveKey = "sk_live_hardcoded";',
  ' export const keep = 1;',
]);

describe('classifyZeroTokenReviewFastPath header-shaped content', () => {
  it('does not fast-path a hunk where an added `++ i;` line hides the code after it', () => {
    expect(
      classifyZeroTokenReviewFastPath({
        files: [{ ...addsPreIncrement, status: 'modified', content: '' }],
      }),
    ).toEqual({ eligible: false });
  });

  it('does not fast-path a hunk where a removed `-- i;` line hides the code after it', () => {
    expect(
      classifyZeroTokenReviewFastPath({
        files: [{ ...removesPreDecrement, status: 'modified', content: '' }],
      }),
    ).toEqual({ eligible: false });
  });

  it('still fast-paths a genuinely comment-only diff', () => {
    expect(
      classifyZeroTokenReviewFastPath({
        files: [{ ...commentOnly, status: 'modified', content: '' }],
      }),
    ).toEqual({ eligible: true, reason: 'comments_or_whitespace_only' });
  });

  it('does not count the file header pair itself as a change', () => {
    // Regression guard for the fix: the FIRST file's `--- a/x` / `+++ b/x`
    // header precedes the first `@@`, so it must stay a header. If it were
    // counted as content this comment-only diff would stop being eligible.
    expect(commentOnly.diff.startsWith('diff --git ')).toBe(true);
    expect(
      classifyZeroTokenReviewFastPath({
        files: [
          { path: 'README.md', status: 'modified', content: '# Docs\n' },
          { ...commentOnly, status: 'modified', content: '' },
        ],
      }),
    ).toEqual({ eligible: true, reason: 'comments_or_whitespace_only' });
  });
});
