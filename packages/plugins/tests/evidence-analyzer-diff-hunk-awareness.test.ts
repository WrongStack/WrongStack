import { describe, expect, it } from 'vitest';
import { keepNonTestChanges, parseUnifiedDiff } from '../src/evidence-analyzer/diff.js';

/**
 * Header detection must be hunk-aware: only a `--- `/`+++ ` pair OUTSIDE a hunk
 * is a file header. Inside a hunk those lines are content — `git diff` renders a
 * removed `-- i;` as `--- i;` and an added `++ i;` as `+++ i;`.
 *
 * Reading them as headers invented a phantom file (path `i;`), dropped the
 * changed line and attributed every following line of the real file to it.
 */
const withGitHeaders = (path: string, body: string[]): string =>
  [
    `diff --git a/${path} b/${path}`,
    'index 1111111..2222222 100644',
    `--- a/${path}`,
    `+++ b/${path}`,
    ...body,
  ].join('\n');

describe('parseUnifiedDiff hunk awareness', () => {
  it('does not invent a phantom file from an added `++ i;` line', () => {
    const files = parseUnifiedDiff(
      withGitHeaders('src/pay.ts', [
        '@@ -1,3 +1,4 @@',
        '-// old note',
        '+// new note',
        '+++ i;',
        '+const liveKey = "sk_live_example";',
        ' export const keep = 1;',
      ]),
    );

    expect(files.map((file) => file.path)).toEqual(['src/pay.ts']);
    expect(files[0]?.added.map((entry) => entry.text)).toEqual([
      '// new note',
      '++ i;',
      'const liveKey = "sk_live_example";',
    ]);
    expect(files[0]?.removed).toEqual(['// old note']);
  });

  it('keeps an in-hunk `--- i;` line as a removal', () => {
    const files = parseUnifiedDiff(
      withGitHeaders('src/pay.ts', [
        '@@ -1,3 +1,3 @@',
        '+// new note',
        '--- i;',
        ' export const keep = 1;',
      ]),
    );

    expect(files).toHaveLength(1);
    expect(files[0]?.path).toBe('src/pay.ts');
    expect(files[0]?.removed).toEqual(['-- i;']);
  });

  it('still splits a two-file diff that carries `diff --git` headers', () => {
    const files = parseUnifiedDiff(
      [
        withGitHeaders('src/one.ts', ['@@ -1,1 +1,1 @@', '-const a = 1;', '+const a = 2;']),
        withGitHeaders('src/two.ts', ['@@ -1,1 +1,2 @@', '+const b = 1;', ' const keep = 2;']),
      ].join('\n'),
    );

    expect(files.map((file) => [file.path, file.added.length, file.removed.length])).toEqual([
      ['src/one.ts', 1, 1],
      ['src/two.ts', 1, 0],
    ]);
  });

  it('splits a plain unified multi-file diff once the declared hunk is consumed', () => {
    const files = parseUnifiedDiff(
      [
        '--- a/src/one.ts',
        '+++ b/src/one.ts',
        '@@ -1,1 +1,1 @@',
        '-const a = 1;',
        '+const a = 2;',
        '--- a/src/two.ts',
        '+++ b/src/two.ts',
        '@@ -1,1 +1,1 @@',
        '-const b = 1;',
        '+const b = 2;',
      ].join('\n'),
    );

    expect(files.map((file) => file.path)).toEqual(['src/one.ts', 'src/two.ts']);
    expect(files[1]?.added.map((entry) => entry.text)).toEqual(['const b = 2;']);
  });
});

describe('keepNonTestChanges hunk awareness', () => {
  it('keeps blanking fixture risk words after an in-hunk `++ counter;` line', () => {
    const kept = keepNonTestChanges(
      withGitHeaders('src/x.test.ts', [
        '@@ -1,3 +1,4 @@',
        '-// old',
        '+// new',
        '+++ counter;',
        '+const fixtureRiskWord = 1;',
        ' export const keep = 1;',
      ]),
    );

    expect(kept).not.toContain('fixtureRiskWord');
  });
});
