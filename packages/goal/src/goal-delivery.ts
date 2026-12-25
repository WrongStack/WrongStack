import { toErrorMessage } from '@wrongstack/core/utils';
import { gitFilterIsolationEnv, runVcs } from '@wrongstack/core/vcs';
import { WorktreeManager } from '@wrongstack/worktree';
import { type GoalCheckoutVerification, verifyGoalCheckout } from './checkout-verifier.js';
import { claimedGoalGraph } from './goal-run-lifecycle.js';
import { summarizeGoal } from './goal-summary.js';
import type { PhaseStore } from './phase-store.js';
import type { PhaseGraph } from './types.js';

/** What a person sees before deciding about a finished Goal's branch. */
export interface GoalDeliveryReview {
  goalId: string;
  title: string;
  branch: string;
  base: string;
  /** The tips that were looked at; a merge is refused when either one moved. */
  branchSha: string;
  baseSha: string;
  /** Commits on the base since the Goal branched off. */
  baseAhead: number;
  commits: string[];
  files: Array<{ path: string; insertions: number; deletions: number }>;
  /** Why it cannot be merged now. */
  blockers: string[];
  /** Those of `blockers` that lie in the Goal itself, not in the project folder. */
  goalBlockers: string[];
  /** The pull request it was published as. */
  pullRequest?: string | undefined;
  /** Why the result counts as unchecked; a merge then needs its own consent. */
  unchecked?: string | undefined;
}

export type GoalMergeResult =
  | { ok: true; sha: string | null; base: string; check: GoalCheckoutVerification }
  | {
      ok: false;
      reason: string;
      conflictFiles?: string[] | undefined;
      /** The merged tree gave no verdict; consent to an unchecked merge may follow. */
      unchecked?: boolean | undefined;
    };

export type ProjectGit = (
  args: string[],
  opts?: { env?: Record<string, string> | undefined; timeoutMs?: number | undefined },
) => Promise<string>;

/** Git in the repository at `cwd`; a failing command throws its error output. */
export async function openProjectGit(cwd: string): Promise<ProjectGit> {
  const env = await gitFilterIsolationEnv('git', cwd, undefined, { checkout: true });
  if (!env) throw new Error('The repository config could not be read.');
  return async (args, opts = {}) => {
    const result = await runVcs('git', args, cwd, {
      env: { ...env, ...opts.env },
      timeoutMs: opts.timeoutMs,
      checkout: true,
    });
    if (result.code !== 0)
      throw new Error(result.stderr.trim() || `git ${args[0]} exited ${result.code}`);
    return result.stdout.trim();
  };
}

/**
 * The first names of `git status --porcelain`. WrongStack itself adds rules to
 * `.gitignore`, so "uncommitted changes" alone would puzzle a person.
 */
function changedFiles(status: string): string {
  const names = status.split('\n').map((line) => line.trim().replace(/^\S+\s+/, ''));
  return names.length > 3 ? `${names.slice(0, 3).join(', ')}, …` : names.join(', ');
}

/** Look at a finished Goal's branch. Reads only. */
export async function reviewGoalDelivery(
  projectRoot: string,
  graph: PhaseGraph,
  ownerId: string | null = null,
): Promise<GoalDeliveryReview> {
  const { workspace } = graph;
  if (!workspace)
    throw new Error(
      'This Goal worked in the project folder itself, so there is no separate branch to merge.',
    );
  const { branch, baseBranch: base } = workspace;
  const git = await openProjectGit(projectRoot);
  const [branchSha, baseSha] = await Promise.all([
    git(['rev-parse', '--verify', `refs/heads/${branch}`]),
    git(['rev-parse', '--verify', `refs/heads/${base}`]),
  ]);
  const [log, ahead, numstat, head, dirty, left] = await Promise.all([
    git(['log', '--format=%h %s', `${baseSha}..${branchSha}`]),
    git(['rev-list', '--count', `${branchSha}..${baseSha}`]),
    git(['diff', '--numstat', '--no-renames', '-z', `${baseSha}...${branchSha}`]),
    git(['rev-parse', '--abbrev-ref', 'HEAD']),
    git(['status', '--porcelain', '--untracked-files=no']),
    // A checkout that was removed by hand leaves the branch, which can still be read.
    openProjectGit(workspace.dir)
      .then((inGoal) => inGoal(['status', '--porcelain']))
      .catch(() => null),
  ]);
  const files = numstat
    .split('\0')
    .map((row) => /^(\d+|-)\t(\d+|-)\t([\s\S]+)$/.exec(row.trimStart()))
    .filter((match) => match !== null)
    .map((match) => ({
      path: match[3] ?? '',
      insertions: Number(match[1]) || 0,
      deletions: Number(match[2]) || 0,
    }));
  const summary = summarizeGoal(graph, ownerId);
  const goalBlockers: string[] = [];
  const blockers: string[] = [];
  const { delivery } = graph;
  if (delivery?.kind === 'merged') goalBlockers.push(describeDelivery(delivery));
  else {
    if (ownerId) goalBlockers.push('The Goal is still running.');
    else if (summary.status !== 'completed') goalBlockers.push(`The Goal is ${summary.status}.`);
    if (files.length === 0) goalBlockers.push('The branch changes no files.');
    if (head !== base)
      blockers.push(`The project folder is on "${head}". Switch it to "${base}" first.`);
    if (dirty)
      blockers.push(
        `The project folder has uncommitted changes (${changedFiles(dirty)}). Commit or stash them first.`,
      );
    if (left === null) goalBlockers.push(`The Goal checkout is missing: ${workspace.dir}`);
    else if (left)
      goalBlockers.push(
        `The Goal checkout has files that are not committed (${changedFiles(left)}). Commit or remove them in ${workspace.dir}`,
      );
  }
  const final = graph.finalVerification;
  const unchecked =
    final?.status === 'passed' && !final.skipped
      ? undefined
      : (final?.note ?? 'The final check did not run.');
  return {
    goalId: graph.id,
    title: graph.title,
    branch,
    base,
    branchSha,
    baseSha,
    baseAhead: Number(ahead) || 0,
    commits: log ? log.split('\n') : [],
    files,
    blockers: [...goalBlockers, ...blockers],
    goalBlockers,
    ...(delivery?.kind === 'pr' ? { pullRequest: delivery.url } : {}),
    ...(unchecked ? { unchecked } : {}),
  };
}

/**
 * Why a branch must not be merged by the plain worktree tools: it holds a
 * Goal, whose merge is checked, agreed to by a person and recorded.
 */
export async function goalBranchRefusal(
  store: Pick<PhaseStore, 'listGoals'>,
  branch: string,
): Promise<string | undefined> {
  // Windows and macOS open the same ref under another spelling.
  const wanted = branch.trim().toLowerCase();
  const goal = (await store.listGoals()).find((entry) => entry.branch?.toLowerCase() === wanted);
  return goal
    ? `This branch belongs to the Goal "${goal.title}". Merge it on the Goal page, or with /goal merge ${goal.id} in the terminal.`
    : undefined;
}

export function describeDelivery(delivery: NonNullable<PhaseGraph['delivery']>): string {
  if (delivery.kind === 'pr') return `Pull request into "${delivery.base}": ${delivery.url}`;
  const commit = delivery.sha ? ` as ${delivery.sha.slice(0, 10)}` : '';
  return `Already merged into "${delivery.base}"${commit}.`;
}

export interface GoalMergeOptions {
  projectRoot: string;
  store: PhaseStore;
  graph: PhaseGraph;
  /** The review a person agreed to. */
  review: Pick<GoalDeliveryReview, 'branchSha' | 'baseSha'>;
  /** The person agreed to a result that no check covers. */
  allowUnchecked?: boolean | undefined;
  signal?: AbortSignal | undefined;
  verify?: typeof verifyGoalCheckout | undefined;
}

/**
 * Squash a finished Goal into its base branch. The merge is built and checked
 * in a checkout of its own: the project folder changes in one step, after the
 * check, or not at all. Only a person may start this.
 */
export async function mergeGoalDelivery(options: GoalMergeOptions): Promise<GoalMergeResult> {
  const { projectRoot, store, graph, review, signal } = options;
  let release: (() => Promise<void>) | undefined;
  try {
    release = await store.acquireGoalRunLease(graph.id, `merge:${process.pid}:${graph.id}`);
    const current = await claimedGoalGraph(store, graph);
    const now = await reviewGoalDelivery(projectRoot, current);
    if (now.blockers.length) return { ok: false, reason: now.blockers.join(' ') };
    if (now.branchSha !== review.branchSha || now.baseSha !== review.baseSha)
      return { ok: false, reason: 'The branches changed since the review. Review it again.' };
    if (now.unchecked && !options.allowUnchecked)
      return { ok: false, unchecked: true, reason: now.unchecked };

    const manager = new WorktreeManager({ projectRoot });
    const handle = await manager.adopt(`goal:${current.id}`, {
      dir: current.workspace?.dir ?? '',
      branch: now.branch,
      baseBranch: now.base,
      ownerLabel: current.title,
    });
    let check: GoalCheckoutVerification = { ok: true };
    let noVerdict = false;
    const result = await manager.merge(handle, {
      squash: true,
      message: mergeMessage(current),
      // Both sides can be fine alone and broken together.
      verify: async ({ cwd }) => {
        check = await (options.verify ?? verifyGoalCheckout)({
          cwd,
          projectRoot,
          final: true,
          signal,
        });
        if (signal?.aborted) return { ok: false, reason: 'The merge was stopped.' };
        if (!check.ok) return { ok: false, reason: check.output ?? 'The merged result failed.' };
        if (check.skipped && !options.allowUnchecked) {
          noVerdict = true;
          return { ok: false, reason: check.note ?? 'The merged result was not checked.' };
        }
        return { ok: true };
      },
    });
    if (!result.ok)
      return {
        ok: false,
        reason: result.conflict
          ? `The Goal conflicts with "${now.base}".`
          : result.stderr?.trim() || 'The merge failed.',
        ...(result.conflictFiles?.length ? { conflictFiles: result.conflictFiles } : {}),
        ...(noVerdict ? { unchecked: true } : {}),
      };
    const sha = result.publishedSha ?? null;
    current.delivery = {
      kind: 'merged',
      at: Date.now(),
      base: now.base,
      ...(sha ? { sha } : {}),
      ...(check.skipped ? { unchecked: true } : {}),
    };
    current.updatedAt = current.delivery.at;
    try {
      await store.save(current);
    } catch (err) {
      // The commit is there; saying "failed" would invite a second merge.
      check = { ...check, note: `The merge is done, but was not recorded: ${toErrorMessage(err)}` };
    }
    return { ok: true, sha, base: now.base, check };
  } catch (err) {
    return { ok: false, reason: toErrorMessage(err) };
  } finally {
    await release?.();
  }
}

/** First line from the title, then what was asked, for the project's history. */
function mergeMessage(graph: PhaseGraph): string {
  const title = graph.title.replace(/\s+/g, ' ').trim().slice(0, 72) || 'Goal';
  const phases = [...graph.phases.values()].map((phase) => `- ${phase.name}`).join('\n');
  return phases ? `${title}\n\n${phases}` : title;
}
