import { type LinkedModules, linkWorkspaceModules } from '@wrongstack/worktree';
import {
  borrowsWorkspacePackages,
  failureExcerpt,
  formatLimit,
  runProjectTests,
} from './project-tests.js';
import {
  type GoalProjectVerificationResult,
  resolveVerificationRoot,
  verifyGoalProject,
} from './project-verifier.js';
import { runCmd } from './verify-command.js';

export interface GoalCheckoutVerification extends GoalProjectVerificationResult {
  /** The final check only: what the project's own tests said. */
  tests?: 'passed' | 'failed' | 'not_run' | undefined;
  /** The check could not start, so no change to the code can make it pass. */
  blocked?: boolean | undefined;
  /** What the verdict does not cover, for a person to read. */
  note?: string | undefined;
}

export interface GoalCheckoutVerifierOptions {
  cwd: string;
  projectRoot?: string | undefined;
  /** The final check of the combined result, which runs the tests too. */
  final?: boolean | undefined;
  /** Aborted when the run is stopped; ends a command that is still going. */
  signal?: AbortSignal | undefined;
}

const DEFAULT_TEST_TIMEOUT_MS = 10 * 60_000;

function testTimeoutMs(): number {
  const value = Number(process.env['WRONGSTACK_GOAL_TEST_TIMEOUT_MS']?.trim() || Number.NaN);
  return Number.isFinite(value) && value >= 1 ? Math.trunc(value) : DEFAULT_TEST_TIMEOUT_MS;
}

const STOPPED: GoalCheckoutVerification = { ok: false, output: 'Verification was stopped.' };

/** The user's own test command, for the final check only. */
async function runTestCommand(
  command: string,
  cwd: string,
  signal: AbortSignal | undefined,
): Promise<GoalCheckoutVerification> {
  const timeoutMs = testTimeoutMs();
  const res = await runCmd(command, [], cwd, true, { timeoutMs, signal });
  if (res.aborted) return STOPPED;
  if (res.timedOut) {
    const note = `Tests did not run (${command}): they did not finish within ${formatLimit(timeoutMs)}`;
    return { ok: true, skipped: true, tests: 'not_run', output: note, note };
  }
  if (res.code === 0) return { ok: true, tests: 'passed' };
  if (res.refused) return { ok: false, blocked: true, tests: 'not_run', output: res.out };
  return {
    ok: false,
    tests: 'failed',
    output: `Tests failed (${command}): exit code ${res.code}\n${failureExcerpt(res.out)}`.trim(),
  };
}

/**
 * The one verification every Goal host runs. A phase check runs the quick
 * scripts (typecheck, lint); the final check adds the project's tests, or the
 * command in `WRONGSTACK_GOAL_TEST_CMD`. A command in
 * `WRONGSTACK_GOAL_VERIFY_CMD` replaces all built-in checks.
 *
 * Tests that give no verdict never fail the run and never count as passed.
 */
export async function verifyGoalCheckout(
  options: GoalCheckoutVerifierOptions,
): Promise<GoalCheckoutVerification> {
  const { cwd, projectRoot, signal } = options;
  const custom = process.env['WRONGSTACK_GOAL_VERIFY_CMD']?.trim();
  const testCommand = options.final
    ? process.env['WRONGSTACK_GOAL_TEST_CMD']?.trim() || undefined
    : undefined;
  if (custom) {
    const timeoutMs = testTimeoutMs();
    const res = await runCmd(custom, [], cwd, true, { timeoutMs, signal });
    if (res.aborted) return STOPPED;
    if (res.timedOut) {
      const note = `${custom} did not finish within ${formatLimit(timeoutMs)}`;
      // A phase must not merge on a check that never ended.
      return options.final
        ? { ok: true, skipped: true, output: note, note }
        : { ok: false, output: `[verify] ${note}` };
    }
    if (res.code === 0)
      return testCommand ? runTestCommand(testCommand, cwd, signal) : { ok: true };
    // A phase hands the whole text to the repair agent; the final one a person reads.
    const text = options.final ? failureExcerpt(res.out) : res.out;
    return {
      ok: false,
      ...(res.refused ? { blocked: true } : {}),
      output: `[verify] exited ${res.code}\n${text}`,
    };
  }

  const { root, parent } = await resolveVerificationRoot(cwd, projectRoot);
  // The checks must see the workspace packages of this checkout. Without the
  // links they see those of the project, and the result says so.
  const links = await linkWorkspaceModules(root, parent).catch(() => undefined);
  if (!links) return runBuiltInChecks(options, root, parent, testCommand);
  let verdict: GoalCheckoutVerification;
  try {
    verdict = await runBuiltInChecks(options, root, parent, testCommand, links);
  } finally {
    await links.release();
  }
  const incomplete = describeIncomplete(links);
  if (verdict.ok || verdict.blocked || !incomplete || signal?.aborted) return verdict;
  // What failed may be the missing files and not the work. Without the links
  // the quick checks still say something, and the tests count as not run.
  const fallback = await runBuiltInChecks(options, root, parent, testCommand);
  return { ...fallback, note: [fallback.note, incomplete].filter(Boolean).join('; ') };
}

/** Why a failure with these links proves nothing about the work. */
function describeIncomplete(links: LinkedModules): string | undefined {
  const list = (names: string[]) =>
    names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
  return (
    [
      links.missing.length ? `not installed in the project: ${list(links.missing)}` : '',
      links.unbuilt.length ? `not built in this checkout: ${list(links.unbuilt)}` : '',
    ]
      .filter(Boolean)
      .join('; ') || undefined
  );
}

async function runBuiltInChecks(
  options: GoalCheckoutVerifierOptions,
  root: string,
  parent: string,
  testCommand: string | undefined,
  links?: LinkedModules | undefined,
): Promise<GoalCheckoutVerification> {
  const { cwd, projectRoot, signal } = options;
  const checks = await verifyGoalProject({ cwd, projectRoot, signal });
  if (signal?.aborted) return STOPPED;
  // The verdict stands, but it may not be about the packages this work changed.
  const borrowed =
    checks.ok && !checks.skipped && (await borrowsWorkspacePackages(root, parent))
      ? 'Typecheck and lint may have seen workspace packages of the main checkout: this checkout has no node_modules'
      : undefined;
  if (!options.final) return borrowed ? { ...checks, note: borrowed } : checks;
  if (!checks.ok) {
    return { ...checks, output: failureExcerpt(checks.output ?? 'the checks failed') };
  }

  if (testCommand) {
    // The user's command may install packages, and must not write through links.
    await links?.release();
    const tests = await runTestCommand(testCommand, cwd, signal);
    const note = [tests.note, checks.skipped ? checks.output : borrowed].filter(Boolean).join('; ');
    return tests.ok && note ? { ...tests, note } : tests;
  }

  const tests = await runProjectTests({
    root,
    projectRoot: parent,
    timeoutMs: testTimeoutMs(),
    signal,
  });
  const command = tests.command ? ` (${tests.command})` : '';
  const unchecked = checks.skipped ? checks.output : borrowed;
  // "verify skipped" beside a passed result read as if nothing had been checked.
  const passedNote = checks.skipped
    ? `The tests passed. Typecheck and lint did not run: ${(checks.output ?? '').replace(/^verify skipped: /, '')}`
    : borrowed;
  switch (tests.status) {
    case 'aborted':
      return STOPPED;
    case 'failed':
      return { ok: false, tests: 'failed', output: `Tests failed${command}: ${tests.detail}` };
    case 'passed':
      return { ok: true, tests: 'passed', ...(passedNote ? { note: passedNote } : {}) };
    default: {
      const note = [`Tests did not run${command}: ${tests.detail}`, unchecked]
        .filter(Boolean)
        .join('; ');
      return {
        ok: true,
        tests: 'not_run',
        note,
        // A project without tests keeps the verdict of its other checks.
        ...(checks.skipped || tests.status === 'not_run' ? { skipped: true, output: note } : {}),
      };
    }
  }
}
