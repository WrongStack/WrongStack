import type { EventMap } from '@wrongstack/contracts/kernel';
import type { TaskNode, TaskResult } from '@wrongstack/contracts/types';
import { toErrorMessage } from '@wrongstack/core/utils';
import type { WorktreeHandle } from '@wrongstack/worktree';
import type { SddParallelRunOptions } from './sdd-parallel-run-types.js';
import { mergedAttempts } from './task-review.js';

interface SddWorktreeState {
  taskCwds: Map<string, string>;
  taskBranches: Map<string, string>;
  taskWorktrees: Map<string, WorktreeHandle>;
  mergedCommits: Array<{ taskId: string; sha: string; title: string }>;
}

export function forgetTaskWorktree(
  state: SddWorktreeState,
  taskId: string,
  opts: { keepBranchLabel?: boolean } = {},
): void {
  state.taskWorktrees.delete(taskId);
  state.taskCwds.delete(taskId);
  if (!opts.keepBranchLabel) state.taskBranches.delete(taskId);
}

/** Returns the tasks that got no worktree, with the reason; they must not run. */
export async function allocateTaskWorktrees(
  opts: SddParallelRunOptions,
  state: SddWorktreeState,
  tasks: TaskNode[],
): Promise<ReadonlyMap<string, string>> {
  const wt = opts.worktrees;
  const failed = new Map<string, string>();
  if (!wt) return failed;
  for (const task of tasks) {
    if (state.taskWorktrees.has(task.id)) continue;
    try {
      const handle = await wt.allocate(`sdd-${task.id}`, {
        slugHint: task.title,
        ownerLabel: task.title,
      });
      if (handle.status === 'active') {
        state.taskWorktrees.set(task.id, handle);
        state.taskCwds.set(task.id, handle.dir);
        state.taskBranches.set(task.id, handle.branch);
        const node = opts.tracker.getNode(task.id);
        if (node) node.metadata = { ...node.metadata, worktreeBranch: handle.branch };
      } else {
        failed.set(task.id, handle.lastError ?? `it is ${handle.status}`);
      }
    } catch (error) {
      failed.set(task.id, toErrorMessage(error));
    }
  }
  return failed;
}

export async function resolveTaskWorktrees(
  opts: SddParallelRunOptions,
  state: SddWorktreeState,
  tasks: TaskNode[],
): Promise<void> {
  const wt = opts.worktrees;
  if (!wt) return;
  for (const task of tasks) {
    const handle = state.taskWorktrees.get(task.id);
    if (!handle) continue;
    const node = opts.tracker.getNode(task.id);
    const status = node?.status;
    const cancelled = Boolean(node?.metadata?.cancelled);
    try {
      if (cancelled) {
        await wt.release(handle, { keep: false });
        forgetTaskWorktree(state, task.id, { keepBranchLabel: false });
      } else if (status === 'completed') {
        await wt.commitAll(handle, `sdd(${task.title}): ${task.id}`);
        await wt.merge(handle, { squash: true });
        await wt.release(handle, { keep: false });
        forgetTaskWorktree(state, task.id);
      } else if (status === 'failed') {
        await wt.release(handle, { keep: false });
        forgetTaskWorktree(state, task.id, { keepBranchLabel: false });
      } else {
        await wt.release(handle, { keep: false });
        forgetTaskWorktree(state, task.id, { keepBranchLabel: false });
      }
    } catch {
      forgetTaskWorktree(state, task.id);
    }
  }
}

/** Integrations of one run follow each other; the manager belongs to the run. */
const integrationQueues = new WeakMap<object, Promise<unknown>>();
/** Another session or the user may commit meanwhile; each time only the check repeats. */
const MOVED_BASE_RETRIES = 3;

/**
 * Merge a finished task into the base branch. Tasks that finish together wait
 * for each other: a merge checked against a base that moved is not published,
 * and the finished work would be thrown away and done again.
 */
export function integrateTaskWorktree(
  params: Parameters<typeof integrateNow>[0],
): ReturnType<typeof integrateNow> {
  const { opts, task } = params;
  const key = opts.worktrees;
  if (!key) return integrateNow(params);
  const turn = (integrationQueues.get(key) ?? Promise.resolve()).then(() =>
    // The caller releases the worktree of a task that was cancelled meanwhile.
    opts.tracker?.getNode(task.id)?.metadata?.cancelled
      ? { ok: false, reason: 'cancelled before it was merged' }
      : integrateNow(params),
  );
  integrationQueues.set(
    key,
    turn.catch(() => undefined),
  );
  return turn;
}

async function integrateNow(params: {
  opts: SddParallelRunOptions;
  state: SddWorktreeState;
  task: TaskNode;
  result?: TaskResult | undefined;
  /** The files that passed the verification before this. */
  verifiedTree?: string | undefined;
  runId: string;
  emit: <K extends keyof EventMap>(event: K, payload: EventMap[K]) => void;
  abortRun: (reason: string) => void;
}): Promise<{
  ok: boolean;
  conflictFiles?: string[];
  reason?: string;
  fatal?: boolean;
  review?: string | undefined;
}> {
  const { opts, state, task, result, runId, emit, abortRun } = params;
  const wt = opts.worktrees;
  if (!wt) return { ok: true };
  const handle = state.taskWorktrees.get(task.id);
  if (!handle) return { ok: true };
  try {
    const committed = await wt.commitAll(handle, `sdd(${task.title}): ${task.id}`);
    if (committed?.error) {
      // A hook or a locked index refused the commit. merge() would only report
      // the uncommitted changes, so name the cause here and keep the work.
      await wt.release(handle, { keep: true }).catch(() => {});
      forgetTaskWorktree(state, task.id, { keepBranchLabel: true });
      return {
        ok: false,
        conflictFiles: [],
        reason: `worktree commit failed (work kept in ${handle.dir}): ${committed.error.trim()}`,
      };
    }
    const baseShaBefore = await wt.baseHead(handle);
    const baseSha = opts.conflictResolver ? baseShaBefore : null;
    const verify = opts.verifyTask;
    // The candidate is a clean checkout: its changes are commits on this base.
    const baseline = baseShaBefore ? { ref: baseShaBefore } : undefined;
    let review: string | undefined;
    const res = await wt.merge(handle, {
      squash: true,
      retryMovedBase: MOVED_BASE_RETRIES,
      verifyInWorktree: true,
      ...(params.verifiedTree ? { verifiedTree: params.verifiedTree } : {}),
      ...(verify
        ? {
            verify: async (candidate: { cwd: string; base?: string; unchanged?: boolean }) => {
              if (candidate.unchanged) return { ok: true };
              const { cwd, base } = candidate;
              const verdict = await verify({
                task,
                result: result ?? ({} as TaskResult),
                cwd,
                // The base may have moved since: then this is another one.
                baseline: base ? { ref: base } : baseline,
                context: opts.context,
              });
              review = verdict.review;
              return verdict;
            },
          }
        : {}),
      ...(opts.conflictResolver
        ? {
            resolve: (info: { conflictFiles: string[]; cwd: string }) =>
              opts.conflictResolver!({
                task,
                conflictFiles: info.conflictFiles,
                cwd: info.cwd,
              }),
          }
        : {}),
    });
    if (res.ok) {
      // Compatibility only: older hosts do not implement candidate verification
      // or return a publication result. Never reset after a verified publication.
      if (res.publishedSha === undefined && res.resolved && opts.verifyTask && baseSha) {
        let regressed: string | undefined;
        try {
          const verdict = await opts.verifyTask({
            task,
            result: result ?? ({} as TaskResult),
            cwd: opts.projectRoot,
            baseline,
            context: opts.context,
          });
          if (!verdict.ok)
            regressed = verdict.reason ?? 'verification failed after conflict resolution';
        } catch (err) {
          regressed = `verification error after conflict resolution: ${String(err)}`;
        }
        if (regressed) {
          const rolledBack = await wt.revertBaseTo(handle, baseSha).catch(() => false);
          if (!rolledBack) {
            abortRun(
              `cannot roll back invalid merge of "${task.title}" (${task.id}): ${regressed}`,
            );
            await wt.release(handle, { keep: true }).catch(() => {});
            forgetTaskWorktree(state, task.id, { keepBranchLabel: true });
            return { ok: false, conflictFiles: [], reason: regressed, fatal: true };
          }
          await wt.release(handle, { keep: false }).catch(() => {});
          forgetTaskWorktree(state, task.id, { keepBranchLabel: true });
          return { ok: false, conflictFiles: [], reason: regressed };
        }
      }
      const baseShaAfter =
        res.publishedSha === undefined ? await wt.baseHead(handle) : res.publishedSha;
      if (baseShaAfter && baseShaAfter !== baseShaBefore) {
        state.mergedCommits.push({ taskId: task.id, sha: baseShaAfter, title: task.title });
        emit('sdd.task.merged', { runId, taskId: task.id, sha: baseShaAfter });
        opts.tracker.patchMetadata(task.id, {
          mergedShas: [...mergedAttempts(task), baseShaAfter],
        });
      }
      // Post-publish cleanup errors must not convert an already-landed merge
      // into a task failure and retry.
      await wt.release(handle, { keep: false }).catch(() => {});
      forgetTaskWorktree(state, task.id);
      return { ok: true, ...(review ? { review } : {}) };
    }
    await wt.release(handle, { keep: false }).catch(() => {});
    forgetTaskWorktree(state, task.id, { keepBranchLabel: true });
    // A non-conflict failure (refused commit, dirty base) is not a "merge
    // conflict"; carry git's reason so the task failure names the real cause.
    return {
      ok: false,
      conflictFiles: res.conflictFiles ?? [],
      ...(res.conflict ? {} : { reason: res.stderr?.trim() || 'worktree merge failed' }),
    };
  } catch (error) {
    await Promise.resolve()
      .then(() => wt.release(handle, { keep: false }))
      .catch(() => {});
    forgetTaskWorktree(state, task.id, { keepBranchLabel: true });
    return {
      ok: false,
      conflictFiles: [],
      reason: `worktree integration failed: ${toErrorMessage(error)}`,
    };
  }
}
