import type { SddBoardSnapshot } from './board-types.js';
import type { SddSubtaskSpec } from './sdd-parallel-run.js';

/**
 * Control surface over a live SDD run, exposed to every steering surface
 * (TUI, CLI-hosted WebUI in-process; standalone WebUI via a control file the
 * run drains). The run itself stays CLI-owned — this is the only sanctioned
 * way to pause / retry / reassign from outside the run loop.
 */
export interface SddRunControl {
  runId: string;
  specId?: string | undefined;
  pause(): void;
  resume(): void;
  stop(): void;
  retryTask(taskId: string): boolean;
  /** Requeue every failed task to pending (board "Retry all failed"). Returns the count. */
  retryAllFailed(): number;
  reassignTask(taskId: string, agentName: string): boolean;
  /** Set/override a task's worker model (+ optional provider). Next dispatch. */
  setTaskModel(taskId: string, model: string | undefined, provider?: string | undefined): boolean;
  /** Set/override a task's fallback model chain. Next dispatch. */
  setTaskFallbacks(taskId: string, fallbackModels: string[] | undefined): boolean;
  /** Set/override a task's completion-gate verification command. Next dispatch. */
  setTaskVerification(taskId: string, verificationCommand: string | undefined): boolean;
  /** A person's answer to a task in review. */
  decideReview?(
    taskId: string,
    decision: import('./task-review.js').SddReviewDecision,
    note?: string | undefined,
  ): boolean;
  /** Cancel a task — abort it if running, else mark it cancelled. */
  cancelTask(taskId: string): Promise<boolean> | boolean;
  /** Delete a not-started task from the graph (refused while running). */
  deleteTask(taskId: string): boolean;
  /** Split a task into sub-tasks (refused while running). Returns the new leaf ids. */
  splitTask(taskId: string, subtasks: SddSubtaskSpec[]): string[];
  /**
   * Remove every git worktree + branch the run created (refused while running —
   * stop first). Returns the number removed.
   */
  cleanupWorktrees(): Promise<number>;
  /**
   * Undo the run's merged commits by reverting each on the base branch (refused
   * while running). History-preserving; refuses on a dirty tree / revert conflict.
   */
  rollback(): Promise<{ ok: boolean; reverted: number; reason?: string }>;
  /** Base branch the run's squash commits land on (worktree runs only). */
  getBaseBranch(): string | undefined;
  /** Squash commits the run landed on the base branch, in landing order. */
  getMergedCommits(): ReadonlyArray<{ taskId: string; sha: string; title: string }>;
  /** Latest board snapshot (built on demand). */
  snapshot(): SddBoardSnapshot;
  isRunning(): boolean;
  /**
   * Settles once `run()` returned and its teardown finished. `isRunning()`
   * turns false on the stop REQUEST, while in-flight workers may still merge
   * and the projector still writes — destructive work must wait on this.
   */
  settled?: Promise<unknown> | undefined;
}

/**
 * In-process registry of the active SDD run. One run is active at a time (a
 * single fleet drives it); a new run replaces the previous. Lives in the CLI
 * process where the fleet runs.
 */
export class SddRunRegistry {
  private current: SddRunControl | null = null;

  register(control: SddRunControl): void {
    this.current = control;
  }

  clear(runId: string): void {
    if (this.current?.runId === runId) this.current = null;
  }

  getActive(): SddRunControl | null {
    return this.current;
  }
}
