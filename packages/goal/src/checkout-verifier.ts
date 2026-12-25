import { failureExcerpt, formatLimit, runProjectTests } from './project-tests.js';
import {
  type GoalProjectVerificationResult,
  resolveVerificationRoot,
  verifyGoalProject,
} from './project-verifier.js';
import { runCmd } from './verify-command.js';

export interface GoalCheckoutVerification extends GoalProjectVerificationResult {
  /** The final check only: what the project's own tests said. */
  tests?: 'passed' | 'failed' | 'not_run' | undefined;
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

/**
 * The one verification every Goal host runs. A phase check runs the quick
 * scripts (typecheck, lint); the final check adds the project's tests. A
 * command in `WRONGSTACK_GOAL_VERIFY_CMD` replaces both.
 *
 * Tests that give no verdict never fail the run and never count as passed.
 */
export async function verifyGoalCheckout(
  options: GoalCheckoutVerifierOptions,
): Promise<GoalCheckoutVerification> {
  const { cwd, projectRoot, signal } = options;
  const custom = process.env['WRONGSTACK_GOAL_VERIFY_CMD']?.trim();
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
    if (res.code === 0) return { ok: true };
    // A phase hands the whole text to the repair agent; the final one a person reads.
    const text = options.final ? failureExcerpt(res.out) : res.out;
    return { ok: false, output: `[verify] exited ${res.code}\n${text}` };
  }

  const checks = await verifyGoalProject({ cwd, projectRoot, signal });
  if (signal?.aborted) return STOPPED;
  if (!options.final) return checks;
  if (!checks.ok) {
    return { ...checks, output: failureExcerpt(checks.output ?? 'the checks failed') };
  }

  const { root, parent } = await resolveVerificationRoot(cwd, projectRoot);
  const tests = await runProjectTests({
    root,
    projectRoot: parent,
    timeoutMs: testTimeoutMs(),
    signal,
  });
  const command = tests.command ? ` (${tests.command})` : '';
  const unchecked = checks.skipped ? checks.output : undefined;
  switch (tests.status) {
    case 'aborted':
      return STOPPED;
    case 'failed':
      return { ok: false, tests: 'failed', output: `Tests failed${command}: ${tests.detail}` };
    case 'passed':
      return { ok: true, tests: 'passed', ...(unchecked ? { note: unchecked } : {}) };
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
