/**
 * Semantic lint: regex candidates from ADDED diff lines only, with new-side
 * line numbers, and only judged violations reported.
 */

import { describe, expect, it, vi } from 'vitest';
import {
  BUILT_IN_SEMANTIC_LINT_RULES,
  findSemanticLintCandidates,
  judgeSemanticLintCandidates,
  parseSemanticLintRules,
  type TypeSafeJudge,
} from '../src/typesafe/index.js';

const DIFF = [
  'diff --git a/src/tool.ts b/src/tool.ts',
  '--- a/src/tool.ts',
  '+++ b/src/tool.ts',
  '@@ -10,3 +10,5 @@ export function tool() {',
  '   async execute(input) {',
  "-    return { status: 'error', message: 'old' };",
  "+    if (!input.path) return { status: 'error', message: 'missing path' };",
  "+    const child = spawn('git', ['status'], { windowsHide: true });",
  '     return run(input);',
  'diff --git a/README.md b/README.md',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -1,1 +1,2 @@',
  ' # Title',
  "+Return { status: 'error' } from tools.",
].join('\n');

describe('findSemanticLintCandidates', () => {
  it('finds added-line hits in source files with new-side line numbers', () => {
    const candidates = findSemanticLintCandidates(DIFF, BUILT_IN_SEMANTIC_LINT_RULES);
    expect(candidates.map((c) => [c.ruleId, c.file, c.line])).toEqual([
      ['tool-error-payload', 'src/tool.ts', 11],
      ['spawn-without-windows-hide', 'src/tool.ts', 12],
    ]);
    expect(candidates[0]?.snippet).toContain('async execute(input)');
  });
});

describe('findSemanticLintCandidates — multi-line calls', () => {
  it('extends the snippet to where the call closes, past the fixed context', () => {
    // First live run: `windowsHide` sat 8 lines below `execFile(`, outside the
    // 6-line window, and Jev (correctly, given what it saw) flagged it.
    const diff = [
      'diff --git a/src/run.ts b/src/run.ts',
      '--- a/src/run.ts',
      '+++ b/src/run.ts',
      '@@ -1,0 +1,14 @@',
      '+export function run(cwd: string) {',
      '+  execFile(',
      "+    'git',",
      '+    args,',
      '+    {',
      '+      cwd,',
      '+      env: buildChildEnv(),',
      "+      encoding: 'utf8',",
      '+      timeout: 30_000,',
      '+      windowsHide: true,',
      '+    },',
      '+    done,',
      '+  );',
      '+}',
    ].join('\n');
    const [candidate] = findSemanticLintCandidates(diff, BUILT_IN_SEMANTIC_LINT_RULES);
    expect(candidate?.snippet).toContain('windowsHide: true');
  });
});

describe('judgeSemanticLintCandidates', () => {
  const judge = (nouls: number[] | Error): TypeSafeJudge => ({
    feature: 'semanticLint',
    model: 'jev-test',
    client: {
      systemOne: vi.fn(async () => {
        if (nouls instanceof Error) throw nouls;
        return {
          answers: Object.fromEntries(nouls.map((noul, i) => [`c${i}`, { type: 'noul', noul }])),
          usage: { inputTokens: 1, outputTokens: 0 },
        } as never;
      }),
    },
  });

  it('reports only judged violations', async () => {
    const candidates = findSemanticLintCandidates(DIFF, BUILT_IN_SEMANTIC_LINT_RULES);
    const result = await judgeSemanticLintCandidates(
      judge([0.95]),
      BUILT_IN_SEMANTIC_LINT_RULES,
      candidates,
    );
    // Each rule is its own request; the stub answers c0 for both.
    expect(result.findings.map((f) => f.ruleId)).toEqual([
      'tool-error-payload',
      'spawn-without-windows-hide',
    ]);
  });

  it('counts candidates as unjudged when the host fails', async () => {
    const candidates = findSemanticLintCandidates(DIFF, BUILT_IN_SEMANTIC_LINT_RULES);
    const result = await judgeSemanticLintCandidates(
      judge(new Error('resting')),
      BUILT_IN_SEMANTIC_LINT_RULES,
      candidates,
    );
    expect(result).toMatchObject({ findings: [], unjudged: 2 });
  });
});

describe('parseSemanticLintRules', () => {
  it('keeps valid rules and names invalid ones', () => {
    const { rules, errors } = parseSemanticLintRules([
      { id: 'ok', pattern: 'TODO', question: 'Is this TODO missing an issue link?' },
      { id: 'bad-regex', pattern: '(', question: 'x?' },
      { id: 'no-question', pattern: 'x' },
    ]);
    expect(rules.map((r) => r.id)).toEqual(['ok']);
    expect(errors).toHaveLength(2);
  });

  // The rules file is repo-committed. It used to be compiled with a bare
  // `new RegExp`; the 2000-char line cap does not stop `(a+)+$`, which took
  // ~0.4 s on a 27-char added line and doubled per character.
  it('refuses catastrophic-backtracking patterns from the repo file', () => {
    const { rules, errors } = parseSemanticLintRules([
      { id: 'nested', pattern: '(a+)+$', question: 'x?' },
      { id: 'files-nested', pattern: 'TODO', files: '(.*a)+$', question: 'x?' },
      { id: 'fine', pattern: 'TODO', files: '\\.ts$', question: 'x?' },
    ]);
    expect(rules.map((r) => r.id)).toEqual(['fine']);
    expect(errors).toEqual([
      expect.stringMatching(/^rule nested: .*backtracking/),
      expect.stringMatching(/^rule files-nested: /),
    ]);
  });
});

describe('findSemanticLintCandidates — header-shaped hunk content', () => {
  // Local rules so the assertions do not depend on the repo rules file.
  const rules = [
    { id: 'increment', pattern: /^\+\+ counter;$/, files: /\.ts$/, question: 'q' },
    { id: 'marker', pattern: /SEMANTIC_LINT_MARKER/, files: /\.ts$/, question: 'q' },
  ];

  // An added source line `++ counter;` renders as `+++ counter;`. It is body
  // content, not a file header: the hunk it belongs to still has declared body
  // lines left. Treating it as a header dropped the line, shifted later line
  // numbers, and replaced `file` with the bogus remainder — so every later
  // candidate in the diff was filtered out by the rules' file patterns.
  it('lints an added line whose source begins with `++ ` and keeps later line numbers', () => {
    const diff = [
      'diff --git a/src/x.ts b/src/x.ts',
      '--- a/src/x.ts',
      '+++ b/src/x.ts',
      '@@ -1,2 +1,4 @@',
      ' const start = 1;',
      '+++ counter;',
      '+// SEMANTIC_LINT_MARKER',
      ' const end = 2;',
    ].join('\n');

    expect(findSemanticLintCandidates(diff, rules).map((c) => [c.ruleId, c.file, c.line])).toEqual([
      ['increment', 'src/x.ts', 2],
      ['marker', 'src/x.ts', 3],
    ]);
  });

  it('reads the pair as a header again once the declared hunk body is consumed', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,1 +1,2 @@',
      ' const a = 1;',
      '+// SEMANTIC_LINT_MARKER_A',
      'diff --git a/src/b.ts b/src/b.ts',
      '--- a/src/b.ts',
      '+++ b/src/b.ts',
      '@@ -1,1 +1,2 @@',
      ' const b = 1;',
      '+// SEMANTIC_LINT_MARKER_B',
    ].join('\n');

    expect(findSemanticLintCandidates(diff, rules).map((c) => [c.file, c.line])).toEqual([
      ['src/a.ts', 2],
      ['src/b.ts', 2],
    ]);
  });

  it('does not let a removed `-- ` line corrupt the file or the line numbers', () => {
    const diff = [
      'diff --git a/src/y.ts b/src/y.ts',
      '--- a/src/y.ts',
      '+++ b/src/y.ts',
      '@@ -1,2 +1,2 @@',
      '--- note',
      ' SELECT 1;',
      '+// SEMANTIC_LINT_MARKER',
    ].join('\n');

    expect(findSemanticLintCandidates(diff, rules).map((c) => [c.file, c.line])).toEqual([
      ['src/y.ts', 2],
    ]);
  });
});
