import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildReviewRecallCorpus,
  hitsCase,
  NOT_A_DEFECT_FIX,
  oldSideLines,
  parseBlamePorcelain,
  parseTribunalSlashOutput,
  scoreTribunalRun,
  summarizeReviewRecall,
} from '../src/review-recall.js';

describe('review-recall parsers', () => {
  it('reads the old-side lines a -U0 diff rewrites, anchoring pure insertions', () => {
    const diff = ['@@ -10,2 +10,3 @@', '-a', '-b', '@@ -20 +21 @@', '-c', '@@ -30,0 +31,2 @@'].join(
      '\n',
    );
    expect(oldSideLines(diff)).toEqual([10, 11, 20, 30]);
  });

  it('attributes each blamed line to its commit, original line and path', () => {
    const sha = 'a'.repeat(40);
    const porcelain = [
      `${sha} 7 12 1`,
      'author x',
      'filename src/old-name.ts',
      '\tconst x = 1;',
      `${sha} 9 14`,
      '\tconst y = 2;',
    ].join('\n');
    expect(parseBlamePorcelain(porcelain)).toEqual([
      { sha, origLine: 7, origPath: 'src/old-name.ts' },
      { sha, origLine: 9, origPath: 'src/old-name.ts' },
    ]);
  });
});

describe('scoring', () => {
  const testCase = {
    id: 'c1',
    fixSha: 'f',
    fixSubject: 'fix: x',
    introSha: 'i',
    file: 'src/a.ts',
    lines: [40, 41],
  };

  it('hits within the line window of the defective file only', () => {
    expect(hitsCase(testCase, [{ file: './src/a.ts', line: 45 }])).toBe(true);
    expect(hitsCase(testCase, [{ file: 'src/a.ts', line: 47 }])).toBe(false);
    expect(hitsCase(testCase, [{ file: 'src/b.ts', line: 40 }])).toBe(false);
    expect(hitsCase(testCase, [{ file: 'src\\a.ts' }])).toBe(true);
  });

  it('separates reviewer recall from verified recall and counts runner failures apart', () => {
    const hit = scoreTribunalRun(testCase, {
      status: 'success',
      claims: [
        { file: 'src/a.ts', line: 41, verdict: 'refuted' },
        { file: 'src/z.ts', line: 1 },
      ],
      findings: [{ file: 'src/z.ts', line: 1, tier: 'plausible' }],
      inputTokens: 100,
      outputTokens: 10,
      costUsd: 0.01,
    });
    expect(hit).toMatchObject({
      reviewerHit: true,
      confirmedHit: false,
      plausibleHit: false,
      otherFindings: 1,
    });
    const confirmed = scoreTribunalRun(testCase, {
      status: 'success',
      claims: [{ file: 'src/a.ts', line: 40 }],
      findings: [{ file: 'src/a.ts', line: 40, tier: 'confirmed' }],
    });
    const failed = scoreTribunalRun(testCase, { status: 'unverified' });
    expect(summarizeReviewRecall([hit, confirmed, failed])).toMatchObject({
      cases: 3,
      runnerFailures: 1,
      reviewerRecall: 1,
      confirmedRecall: 0.5,
      otherFindingsPerCase: 0.5,
      tokens: 110,
    });
  });
});

describe('buildReviewRecallCorpus', () => {
  let repo: string;
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const write = async (rel: string, text: string) => {
    await fs.mkdir(path.dirname(path.join(repo, rel)), { recursive: true });
    await fs.writeFile(path.join(repo, rel), text);
  };

  beforeEach(async () => {
    repo = await fs.mkdtemp(path.join(os.tmpdir(), 'review-recall-'));
    git('init', '-q');
    git('config', 'core.autocrlf', 'false');
    git('config', 'core.quotePath', 'true');
    git('config', 'user.email', 'bench@example.test');
    git('config', 'user.name', 'bench');
    await write('src/math.ts', 'export const one = 1;\n');
    git('add', '-A');
    git('commit', '-qm', 'initial');
  });
  afterEach(async () => {
    await fs.rm(repo, { recursive: true, force: true });
  });

  it('preserves a Unicode source path when Git is configured to quote paths', async () => {
    const file = 'src/ölçü.ts';
    await write(file, 'export const half = (n: number) => n / 3;\n');
    git('add', '-A');
    git('commit', '-qm', 'feat: half');
    const introSha = git('rev-parse', 'HEAD');
    await write(file, 'export const half = (n: number) => n / 2;\n');
    await write('tests/math.test.ts', 'test("half", () => {});\n');
    git('add', '-A');
    git('commit', '-qm', 'fix: half divides by two');

    const cases = await buildReviewRecallCorpus(repo);
    expect(cases).toEqual([expect.objectContaining({ file, introSha, lines: [1] })]);
    expect(git('config', 'core.quotePath')).toBe('true');
  });

  it('points a fix-with-test back at the commit that introduced the fixed line', async () => {
    await write(
      'src/math.ts',
      'export const one = 1;\nexport const half = (n: number) => n / 3;\n',
    );
    git('commit', '-qam', 'feat: half');
    const intro = git('rev-parse', 'HEAD');
    await write(
      'src/math.ts',
      'export const one = 1;\nexport const half = (n: number) => n / 2;\n',
    );
    await write('tests/math.test.ts', 'test("half", () => {});\n');
    git('add', '-A');
    git('commit', '-qm', 'fix: half divides by two');
    // A fix without a test is not ground truth.
    await write(
      'src/math.ts',
      'export const one = 1;\nexport const half = (n: number) => n * 0.5;\n',
    );
    git('commit', '-qam', 'fix: style');

    const cases = await buildReviewRecallCorpus(repo, { maxCases: 5 });
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({
      introSha: intro,
      file: 'src/math.ts',
      lines: [2],
      fixSubject: 'fix: half divides by two',
    });
  });
});

describe('parseTribunalSlashOutput', () => {
  it('takes metadata.tribunal from the slash result line, past log noise', () => {
    const stdout = [
      'some banner',
      JSON.stringify({
        type: 'slash',
        command: 'tribunal',
        ok: true,
        message: 'x',
        metadata: { tribunal: { status: 'success', findings: [] } },
      }),
      '',
    ].join('\n');
    expect(parseTribunalSlashOutput(stdout)).toEqual({ status: 'success', findings: [] });
  });

  it('reports a model turn or a thrown command as a runner failure', () => {
    expect(parseTribunalSlashOutput('{"status":"completed","finalText":"hi"}').status).toBe(
      'failed',
    );
    expect(
      parseTribunalSlashOutput('{"type":"slash","command":"tribunal","ok":false,"error":"boom"}'),
    ).toEqual({ status: 'failed', failureReason: 'boom' });
  });
});

describe('NOT_A_DEFECT_FIX', () => {
  it('drops release, CI and tooling fixes but keeps defect fixes', () => {
    expect(NOT_A_DEFECT_FIX.test('fix(release): repair 1.7.23 coverage failures')).toBe(true);
    expect(NOT_A_DEFECT_FIX.test('fix(ci): resolve flaky job')).toBe(true);
    expect(NOT_A_DEFECT_FIX.test('fix: typo in help')).toBe(true);
    expect(NOT_A_DEFECT_FIX.test('fix(cli): HQ path segments use the safe-segment rule')).toBe(
      false,
    );
    expect(NOT_A_DEFECT_FIX.test('fix(mcp): a missing stdio command is named under Bun too')).toBe(
      false,
    );
  });
});
