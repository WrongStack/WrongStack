import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * Review-recall benchmark: does a reviewer flag a bug in the commit that
 * introduced it?
 *
 * Ground truth comes from history. A `fix(...)` commit that also touches a
 * test marks a real defect; blaming the lines it changed, at its parent,
 * names the commit that introduced them. Reviewing THAT commit leaks nothing:
 * neither the fix nor its regression test exists yet in its tree.
 */
export interface ReviewRecallCase {
  id: string;
  fixSha: string;
  fixSubject: string;
  /** Commit under review: the one that last touched the fixed lines. */
  introSha: string;
  /** Defective file and lines as they stand in `introSha`'s tree. */
  file: string;
  lines: number[];
}

export interface BuildCorpusOptions {
  maxCases?: number | undefined;
  /** Fix commits scanned, newest first. */
  scanLimit?: number | undefined;
  /** Largest fix (changed source lines) still treated as one pinpointed defect. */
  maxFixLines?: number | undefined;
  /** Largest introducing commit (changed files) still worth one review. */
  maxIntroFiles?: number | undefined;
}

const TEST_PATH = /(^|\/)(tests?|__tests__|spec|e2e)\/|\.(test|spec)\.[^./]+$/;
const SOURCE_PATH = /\.(m?[jt]sx?|c[jt]s|rs|go|py)$/;
/** Fixes of the build, release or tooling rather than one defect in code. */
export const NOT_A_DEFECT_FIX =
  /^fix\((release|ci|build|deps?|docs?|lint|format|tests?)\)|\b(coverage|flaky|typo|lint|formatting)\b/i;

async function git(repo: string, args: string[]): Promise<string> {
  // Keep Unicode paths literal in both the changed-file list and blame output.
  const { stdout } = await execFileAsync('git', ['-c', 'core.quotePath=false', ...args], {
    cwd: repo,
    maxBuffer: 64 * 1024 * 1024,
  });
  return stdout;
}

/** Old-side line ranges a unified `-U0` diff removes or rewrites. */
export function oldSideLines(diff: string): number[] {
  const lines: number[] = [];
  for (const match of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/gm)) {
    const start = Number(match[1]);
    const count = match[2] === undefined ? 1 : Number(match[2]);
    // A pure insertion (count 0) sits after `start`: the line it follows is the anchor.
    if (count === 0) lines.push(Math.max(1, start));
    for (let i = 0; i < count; i++) lines.push(start + i);
  }
  return lines;
}

/** `git blame --porcelain` → commit, original line and original path per blamed line. */
export function parseBlamePorcelain(
  output: string,
): Array<{ sha: string; origLine: number; origPath: string | undefined }> {
  const out: Array<{ sha: string; origLine: number; origPath: string | undefined }> = [];
  const paths = new Map<string, string>();
  let current: { sha: string; origLine: number } | null = null;
  for (const line of output.split('\n')) {
    const header = /^([0-9a-f]{40}) (\d+) \d+/.exec(line);
    if (header) {
      current = { sha: header[1] as string, origLine: Number(header[2]) };
      continue;
    }
    if (current && line.startsWith('filename ')) paths.set(current.sha, line.slice(9));
    if (current && line.startsWith('\t')) {
      out.push({ ...current, origPath: paths.get(current.sha) });
      current = null;
    }
  }
  return out;
}

/** Builds cases from this repository's own fix history. Deterministic for a given HEAD. */
export async function buildReviewRecallCorpus(
  repo: string,
  options: BuildCorpusOptions = {},
): Promise<ReviewRecallCase[]> {
  const maxCases = options.maxCases ?? 10;
  const maxFixLines = options.maxFixLines ?? 40;
  const maxIntroFiles = options.maxIntroFiles ?? 15;
  const log = await git(repo, [
    'log',
    '--no-merges',
    '-E',
    '--grep=^fix',
    `--max-count=${options.scanLimit ?? 400}`,
    '--format=%H%x1f%s',
  ]);
  const cases: ReviewRecallCase[] = [];
  const seenIntro = new Set<string>();
  for (const record of log.split('\n')) {
    if (cases.length >= maxCases) break;
    const [fixSha, subject] = record.split('\x1f');
    if (!fixSha || !subject || NOT_A_DEFECT_FIX.test(subject)) continue;
    const names = (await git(repo, ['show', '--format=', '--name-only', '--no-renames', fixSha]))
      .split('\n')
      .filter(Boolean);
    const tests = names.filter((n) => TEST_PATH.test(n));
    const sources = names.filter((n) => SOURCE_PATH.test(n) && !TEST_PATH.test(n));
    if (tests.length === 0 || sources.length !== 1) continue;
    const file = sources[0] as string;
    const diff = await git(repo, ['diff', '-U0', '--no-color', `${fixSha}^`, fixSha, '--', file]);
    const lines = oldSideLines(diff);
    if (lines.length === 0 || lines.length > maxFixLines) continue;

    const blame = parseBlamePorcelain(
      await git(repo, [
        'blame',
        '--porcelain',
        // Skip whitespace-only, moved and copied lines: a format pass or file split
        // is not the commit that introduced the defect.
        '-w',
        '-M',
        '-C',
        ...lines.flatMap((l) => ['-L', `${l},${l}`]),
        `${fixSha}^`,
        '--',
        file,
      ]).catch(() => ''),
    );
    const bySha = new Map<string, Array<{ origLine: number; origPath: string | undefined }>>();
    for (const b of blame) bySha.set(b.sha, [...(bySha.get(b.sha) ?? []), b]);
    const [introSha, introLines] = [...bySha].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
    if (!introSha || !introLines || seenIntro.has(introSha)) continue;
    const parents = (await git(repo, ['rev-list', '--parents', '-n', '1', introSha]))
      .trim()
      .split(' ');
    if (parents.length !== 2) continue; // root or merge commit: no single-parent review
    const introFiles = (await git(repo, ['show', '--format=', '--name-only', introSha]))
      .split('\n')
      .filter(Boolean);
    if (introFiles.length > maxIntroFiles) continue;
    seenIntro.add(introSha);
    cases.push({
      id: `fix-${fixSha.slice(0, 10)}`,
      fixSha,
      fixSubject: subject,
      introSha,
      file: introLines[0]?.origPath ?? file,
      lines: [...new Set(introLines.map((l) => l.origLine))].sort((a, b) => a - b),
    });
  }
  return cases;
}

export interface ReviewedLocation {
  file?: string | undefined;
  line?: number | undefined;
}

/** A reviewer "hits" a case when it cites the defective file within `window` lines of the truth. */
export function hitsCase(
  testCase: Pick<ReviewRecallCase, 'file' | 'lines'>,
  locations: readonly ReviewedLocation[],
  window = 5,
): boolean {
  const norm = (p: string) => p.replaceAll('\\', '/').replace(/^\.\//, '');
  return locations.some(
    (loc) =>
      loc.file !== undefined &&
      norm(loc.file) === norm(testCase.file) &&
      (loc.line === undefined ||
        testCase.lines.some((l) => Math.abs(l - (loc.line as number)) <= window)),
  );
}

/** What `wstack --output-json "/tribunal <sha> …"` reports under `metadata.tribunal`. */
export interface TribunalRunMetadata {
  status: string;
  claims?: Array<ReviewedLocation & { verdict?: string | null }>;
  findings?: Array<ReviewedLocation & { tier?: string }>;
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
  durationMs?: number;
  failureReason?: string;
}

export interface ReviewRecallScore {
  caseId: string;
  status: string;
  /** The reviewer named the defect at all, before verification. */
  reviewerHit: boolean;
  /** A confirmed (or plausible) finding names it. */
  confirmedHit: boolean;
  plausibleHit: boolean;
  /** Claims about other places: candidates for noise, judged by a human. */
  otherFindings: number;
  tokens: number;
  costUsd: number;
  durationMs: number;
}

export function scoreTribunalRun(
  testCase: ReviewRecallCase,
  run: TribunalRunMetadata,
): ReviewRecallScore {
  const findings = run.findings ?? [];
  const confirmed = findings.filter((f) => f.tier === 'confirmed' || f.tier === 'proven');
  return {
    caseId: testCase.id,
    status: run.status,
    reviewerHit: hitsCase(testCase, run.claims ?? []),
    confirmedHit: hitsCase(testCase, confirmed),
    plausibleHit: hitsCase(testCase, findings),
    otherFindings: findings.filter((f) => !hitsCase(testCase, [f])).length,
    tokens: (run.inputTokens ?? 0) + (run.outputTokens ?? 0),
    costUsd: run.costUsd ?? 0,
    durationMs: run.durationMs ?? 0,
  };
}

export interface ReviewRecallSummary {
  cases: number;
  /** Runs that failed or went unverified: runner failures, not misses. */
  runnerFailures: number;
  reviewerRecall: number;
  confirmedRecall: number;
  plausibleRecall: number;
  otherFindingsPerCase: number;
  tokens: number;
  costUsd: number;
}

export function summarizeReviewRecall(scores: readonly ReviewRecallScore[]): ReviewRecallSummary {
  const ran = scores.filter((s) => s.status === 'success');
  const rate = (pick: (s: ReviewRecallScore) => boolean) =>
    ran.length === 0 ? 0 : ran.filter(pick).length / ran.length;
  return {
    cases: scores.length,
    runnerFailures: scores.length - ran.length,
    reviewerRecall: rate((s) => s.reviewerHit),
    confirmedRecall: rate((s) => s.confirmedHit),
    plausibleRecall: rate((s) => s.plausibleHit),
    otherFindingsPerCase:
      ran.length === 0 ? 0 : ran.reduce((n, s) => n + s.otherFindings, 0) / ran.length,
    tokens: scores.reduce((n, s) => n + s.tokens, 0),
    costUsd: scores.reduce((n, s) => n + s.costUsd, 0),
  };
}

export interface RunTribunalCaseOptions {
  repo: string;
  /** Runtime that executes the CLI entry (bun or node). */
  runtime: string;
  /** `packages/cli/dist/index.js` of the build under test. */
  wstackEntry: string;
  timeoutMs?: number | undefined;
  /** Extra `/tribunal` flags, e.g. `--plausible`. */
  tribunalArgs?: string[] | undefined;
  signal?: AbortSignal | undefined;
}

/** Pulls `metadata.tribunal` out of a one-shot `--output-json` slash result. */
export function parseTribunalSlashOutput(stdout: string): TribunalRunMetadata {
  for (const line of stdout.trim().split('\n').reverse()) {
    if (!line.startsWith('{')) continue;
    try {
      const parsed = JSON.parse(line) as {
        type?: string;
        ok?: boolean;
        error?: string;
        metadata?: { tribunal?: TribunalRunMetadata };
      };
      if (parsed.type !== 'slash') continue;
      if (parsed.metadata?.tribunal) return parsed.metadata.tribunal;
      return { status: 'failed', failureReason: parsed.error ?? 'no tribunal metadata' };
    } catch {
      /* not the result line */
    }
  }
  return { status: 'failed', failureReason: 'no slash result line on stdout' };
}

/**
 * Reviews one case's introducing commit with the real CLI. The prompt goes in
 * an argument array (no shell), so no shell path conversion can rewrite
 * `/tribunal` into a file path and turn the run into a model turn.
 */
export async function runTribunalCase(
  testCase: ReviewRecallCase,
  options: RunTribunalCaseOptions,
): Promise<TribunalRunMetadata> {
  const prompt = [
    '/tribunal',
    testCase.introSha,
    '--no-save',
    ...(options.tribunalArgs ?? []),
  ].join(' ');
  try {
    const { stdout } = await execFileAsync(
      options.runtime,
      [options.wstackEntry, '--prompt', prompt, '--output-json', '--no-tui', '--no-interactive'],
      {
        cwd: options.repo,
        timeout: options.timeoutMs ?? 30 * 60_000,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        ...(options.signal ? { signal: options.signal } : {}),
      },
    );
    return parseTribunalSlashOutput(stdout);
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout ?? '';
    const parsed = parseTribunalSlashOutput(stdout);
    return parsed.status === 'failed' && parsed.failureReason === 'no slash result line on stdout'
      ? { status: 'failed', failureReason: (err as Error).message.slice(0, 500) }
      : parsed;
  }
}
