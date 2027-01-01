/**
 * Escalation plugin: System One criterion check.
 *
 * An `agent` check is a criterion no deterministic verifier can decide, and
 * the agent escalation it asks for is a placeholder that reports "not yet
 * dispatched". Many such criteria are a narrow question over evidence that
 * is already on disk — "does this change do X?" — which is the citation-check
 * shape: does the evidence support the claim?
 *
 * When a host has installed a criterion judge (a TypeSafe System One Noul,
 * see `setKanbanCriterionJudge`), this plugin answers `agent` checks from the
 * diff since the task started:
 *
 *   - probability ≥ `passAt` with changed files to cite  → passed
 *   - probability ≤ `failAt` with the whole diff shown    → failed
 *   - anything else, no evidence, or no judge / failure   → skipped, exactly
 *     the result the agent placeholder gives, so the escalation stays open.
 *
 * Kanban does not depend on the TypeSafe client; the judge is a plain
 * function the host builds, so nothing here knows about accounts, rests or
 * credentials. Without an installed judge `canHandle` is false and the
 * registry behaves as if this plugin did not exist.
 */
import type { KanbanBackingRef, KanbanCheck, KanbanVerificationCheckResult } from '../../types.js';
import type { VerificationContext } from '../verification-context.js';
import type { VerifierPlugin } from '../verifier-plugin.js';

export interface KanbanCriterionJudgeInput {
  criterion: string;
  /** Unified diff of the changed files, bounded. */
  diff: string;
  changedFiles: string[];
}

export interface KanbanCriterionJudgeResult {
  /** Probability the evidence shows the criterion is met, 0..1. */
  probability: number;
  /** Model that answered, for the report. */
  model?: string | undefined;
}

/** Returns `undefined` when no judgment is available (host resting, failure). */
export type KanbanCriterionJudge = (
  input: KanbanCriterionJudgeInput,
) => Promise<KanbanCriterionJudgeResult | undefined>;

let installed: (() => KanbanCriterionJudge | undefined) | undefined;
let installedIsAvailable: (() => boolean) | undefined;

export interface KanbanCriterionJudgeInstallOptions {
  /**
   * Synchronous availability probe consulted by `canHandle`. The project
   * daemon uses it so `agent` checks stay with the registry's ordinary
   * "no verifier plugin" answer for a caller that offered no judge. Hosts
   * omit it: an installed getter counts as available.
   */
  isAvailable?: (() => boolean) | undefined;
}

/**
 * Install (or clear, with `undefined`) the process-wide criterion judge.
 * A getter, so a host can resolve its account per check.
 *
 * Verification normally runs inside the project daemon, which is a different
 * process: a host-installed judge reaches it because the Kanban IPC client
 * offers it on every domain call and answers the daemon's judge requests with
 * {@link runInstalledKanbanCriterionJudge}. The daemon never judges itself.
 */
export function setKanbanCriterionJudge(
  getJudge: (() => KanbanCriterionJudge | undefined) | undefined,
  options: KanbanCriterionJudgeInstallOptions = {},
): void {
  installed = getJudge;
  installedIsAvailable = getJudge === undefined ? undefined : options.isAvailable;
}

/** Whether an `agent` check of the current call would be offered to a judge. */
export function isKanbanCriterionJudgeAvailable(): boolean {
  return installed !== undefined && (installedIsAvailable?.() ?? true);
}

/** Whether this process has a judge getter installed (cheap; no account lookup). */
export function hasInstalledKanbanCriterionJudge(): boolean {
  return installed !== undefined;
}

/**
 * Judge with this process's installed judge. `undefined` when none is
 * installed, the getter yields none, or the judge throws — never a verdict
 * invented on failure.
 */
export async function runInstalledKanbanCriterionJudge(
  input: KanbanCriterionJudgeInput,
): Promise<KanbanCriterionJudgeResult | undefined> {
  try {
    const judge = installed?.();
    return judge ? await judge(input) : undefined;
  } catch {
    return undefined;
  }
}

const MAX_DIFF_CHARS = 24_000;
const MAX_FILES = 40;

/** WrongStack's own project state (boards, memories, …): not work, and not for a judge to read. */
function isProjectState(path: string): boolean {
  return /^\.wrongstack(?:[\\/]|$)/.test(path);
}

export interface SystemOneVerifierOptions {
  passAt?: number | undefined;
  failAt?: number | undefined;
}

export class SystemOneVerifierPlugin implements VerifierPlugin {
  readonly id = 'system-one';
  readonly kind = 'escalation' as const;
  private readonly passAt: number;
  private readonly failAt: number;

  constructor(opts: SystemOneVerifierOptions = {}) {
    const rawPass = opts.passAt ?? 0.92;
    const rawFail = opts.failAt ?? 0.08;
    const validPair =
      Number.isFinite(rawPass) &&
      Number.isFinite(rawFail) &&
      rawPass > 0 &&
      rawPass <= 1 &&
      rawFail >= 0 &&
      rawFail < 1 &&
      rawFail < rawPass;
    this.passAt = validPair ? rawPass : 0.92;
    this.failAt = validPair ? rawFail : 0.08;
  }

  canHandle(checkType: string): boolean {
    return checkType === 'agent' && isKanbanCriterionJudgeAvailable();
  }

  /** Human-set status is not re-judged; automated outcomes must be refreshed. */
  accepts(check: KanbanCheck): boolean {
    return (
      (check.status !== 'passed' && check.status !== 'failed') ||
      check.checkedBy === 'agent' ||
      check.checkedBy === 'system'
    );
  }

  async verify(
    check: KanbanCheck,
    context: VerificationContext,
  ): Promise<KanbanVerificationCheckResult> {
    const undecided = (message: string): KanbanVerificationCheckResult => ({
      checkId: check.id,
      description: check.description,
      type: check.type,
      status: 'skipped',
      evidence: { escalation: 'agent', message },
      error: 'Agent escalation not yet dispatched.',
    });

    const judge = installed?.();
    if (!judge) return undecided('No System One judge available; dispatch an agent.');

    let allChanged: string[];
    try {
      allChanged = (await context.diffSince()).map((entry) => entry.path);
      // Only without a baseline: the working tree also holds changes that were
      // there before the task started, and those are not its work.
      if (!context.taskBaselineTree) {
        allChanged = [...new Set([...allChanged, ...(await context.gitStatus()).files])];
      }
    } catch {
      return undecided('The changes could not be read; dispatch an agent.');
    }
    allChanged = allChanged.filter((path) => !isProjectState(path));
    if (allChanged.length === 0) {
      return undecided('No changed files to judge the criterion against.');
    }
    const changedFiles = allChanged.slice(0, MAX_FILES);
    let fullDiff: string;
    try {
      fullDiff = await context.gitDiffForFiles(changedFiles);
    } catch {
      return undecided('The changes could not be diffed; dispatch an agent.');
    }
    if (!fullDiff.trim()) return undecided('The changes have no readable diff; dispatch an agent.');
    const diff = fullDiff.slice(0, MAX_DIFF_CHARS);
    const partial = changedFiles.length < allChanged.length || diff.length < fullDiff.length;

    let verdict: KanbanCriterionJudgeResult | undefined;
    try {
      verdict = await judge({ criterion: check.description, diff, changedFiles });
    } catch {
      verdict = undefined;
    }
    if (!verdict) return undecided('System One gave no judgment; dispatch an agent.');

    const p = verdict.probability;
    if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 1) {
      return undecided('System One returned an invalid probability; dispatch an agent.');
    }
    const backingRefs: KanbanBackingRef[] = changedFiles.slice(0, 10).map((path) => ({
      kind: 'diff',
      path,
      summary: `Changed file judged against the criterion (System One p=${p.toFixed(2)})`,
    }));
    const evidence = {
      verifier: 'system-one',
      probability: p,
      ...(verdict.model ? { model: verdict.model } : {}),
      changedFiles: changedFiles.length,
    };
    if (p >= this.passAt) {
      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: 'passed',
        evidence,
        backingRefs,
      };
    }
    if (p <= this.failAt && partial) {
      return undecided(
        'System One did not see the criterion met, but it saw only part of the changes; dispatch an agent.',
      );
    }
    if (p <= this.failAt) {
      return {
        checkId: check.id,
        description: check.description,
        type: check.type,
        status: 'failed',
        evidence,
        backingRefs,
        error: 'The changes do not show this criterion being met.',
      };
    }
    return undecided(
      `System One was not decisive (p=${p.toFixed(2)}); dispatch an agent for this criterion.`,
    );
  }
}
