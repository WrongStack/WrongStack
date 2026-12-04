/**
 * `file-gathering.ts` compiles caller- and model-supplied globs to decide which
 * paths a security scan includes or excludes.
 *
 * It used to compile them to a backtracking `RegExp` (`*` → `[^/]*`, `**` →
 * `.*`, anchored). Two wildcards separated by a literal give the engine an
 * exponential number of ways to split a NON-matching subject, and V8's regex
 * engine is uninterruptible — so a short glob froze the whole scan:
 *
 *   '*a'.repeat(4) vs a 256-char path →  142 ms
 *   '*a'.repeat(5) vs the same path   → 10.9 s  (measured on this repo)
 *
 * `shouldExcludeDir` on the same pair measured 21.0 s. These patterns arrive
 * from generated skill `targetFiles` (model output) and caller-supplied
 * `excludePaths`, and the same compiler backs `gatherFiles` `includePatterns`.
 *
 * Matching now runs on `@wrongstack/core`'s linear NFA (the same matcher
 * `glob-match.ts` uses). These tests pin the bound and the dialect the swap
 * must preserve.
 */

import { describe, expect, it } from 'vitest';
import { shouldExcludeDir, shouldExcludeFile } from '../src/file-gathering.js';

/** 256 chars, no `/`, ending in a literal the wildcard chain cannot satisfy. */
const NON_MATCHING_SUBJECT = `${'a'.repeat(255)}X`;

function elapsedMs(fn: () => void): number {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
}

describe('file-gathering glob matching is linear, not backtracking', () => {
  it('answers a repeated-wildcard glob without catastrophic backtracking', () => {
    // Pre-fix this needed 10.9 s; the linear matcher needs well under 1 ms.
    // The bound is deliberately generous so a loaded CI machine cannot fail it
    // spuriously while the pre-fix cost stays orders of magnitude above it.
    const pattern = '*a'.repeat(5);
    let excluded = true;
    const ms = elapsedMs(() => {
      excluded = shouldExcludeFile('miss.ts', NON_MATCHING_SUBJECT, [pattern]);
    });
    expect(excluded).toBe(false);
    expect(ms).toBeLessThan(250);
  });

  it('answers the same glob through the directory path without backtracking', () => {
    const pattern = '*a'.repeat(5);
    let excluded = true;
    const ms = elapsedMs(() => {
      excluded = shouldExcludeDir('miss', NON_MATCHING_SUBJECT, [pattern]);
    });
    expect(excluded).toBe(false);
    expect(ms).toBeLessThan(250);
  });

  it('still bounds the repeated-globstar shape fixed earlier (F238)', () => {
    const pattern = `${'**/'.repeat(24)}target.ts`;
    const candidate = `${'a/'.repeat(24)}miss.ts`;
    expect(shouldExcludeFile('miss.ts', candidate, [pattern])).toBe(false);
    expect(shouldExcludeFile('target.ts', 'a/b/c/target.ts', [pattern])).toBe(true);
  });
});

describe('file-gathering keeps its glob dialect after the matcher swap', () => {
  it('treats brackets as literals, not a character class', () => {
    // This dialect has no `[...]` classes: `*[ab].ts` means "anything, then
    // the literal text `[ab].ts`". A matcher that honoured classes would match
    // `a.ts` here — and would therefore exclude/include a different file set
    // than the configuration asked for.
    expect(shouldExcludeFile('a.ts', 'x/a.ts', ['*[ab].ts'])).toBe(false);
    expect(shouldExcludeFile('b.ts', 'x/b.ts', ['*[ab].ts'])).toBe(false);
    // ...while the literal text itself still matches (`*` never crosses `/`).
    expect(shouldExcludeFile('x[ab].ts', 'x[ab].ts', ['*[ab].ts'])).toBe(true);
  });

  it('still honours the wildcards the dialect does define', () => {
    // `**/` spans zero or more whole directories.
    expect(shouldExcludeFile('x.ts', 'a/b/x.ts', ['**/*.ts'])).toBe(true);
    expect(shouldExcludeFile('x.js', 'a/b/x.js', ['**/*.ts'])).toBe(false);
    // A leading `**/` matches at the repository root too.
    expect(shouldExcludeFile('x.ts', 'x.ts', ['**/*.ts'])).toBe(true);
    // `?` is exactly one character and never crosses `/`.
    expect(shouldExcludeFile('a1.ts', 'a1.ts', ['a?.ts'])).toBe(true);
    expect(shouldExcludeFile('a12.ts', 'a12.ts', ['a?.ts'])).toBe(false);
    expect(shouldExcludeFile('a/.ts', 'a/.ts', ['a?.ts'])).toBe(false);
    // `**` inside a path still matches across separators.
    expect(shouldExcludeDir('migrations', 'db/migrations', ['**/migrations/**'])).toBe(true);
    expect(shouldExcludeDir('my-migrations', 'my-migrations', ['**/migrations/**'])).toBe(false);
    // Windows separators and leading `./` are normalised before matching.
    expect(shouldExcludeFile('x.ts', 'a\\b\\x.ts', ['**/*.ts'])).toBe(true);
    expect(shouldExcludeFile('x.ts', 'x.ts', ['./x.ts'])).toBe(true);
  });

  it('keeps the plain-name fast path exact', () => {
    // A pattern with no wildcard and no separator compares the entry name
    // exactly, so `node_modules` must not match `node_modules_extra`.
    expect(shouldExcludeDir('node_modules', 'node_modules')).toBe(true);
    expect(shouldExcludeDir('node_modules_extra', 'node_modules_extra')).toBe(false);
  });
});
