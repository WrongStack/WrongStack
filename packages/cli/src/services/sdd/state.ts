import type { TaskGraph } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import {
  type AISpecBuilder,
  type AISpecPhase,
  SpecVersioning,
  type TaskStore,
  type TaskTracker,
} from '@wrongstack/sdd';

/** Key used to store SDD session state in ctx.meta for session isolation. */
const SDD_META_KEY = 'sdd.state';

/** Single shared SDD session state for the process lifetime. */
export class SDDState {
  private builder: AISpecBuilder | null = null;
  private taskStore: TaskStore | null = null;
  private taskTracker: TaskTracker | null = null;
  private taskGraph: TaskGraph | null = null;
  private sessionStartTime: number = Date.now();
  private phaseStartTime: number = Date.now();
  private versioning: SpecVersioning | null = null;

  getBuilder(): AISpecBuilder | null {
    return this.builder;
  }
  setBuilder(b: AISpecBuilder | null) {
    this.builder = b;
  }
  getTaskStore(): TaskStore | null {
    return this.taskStore;
  }
  setTaskStore(s: TaskStore | null) {
    this.taskStore = s;
  }
  getTaskTracker(): TaskTracker | null {
    return this.taskTracker;
  }
  setTaskTracker(t: TaskTracker | null, graph: TaskGraph | null = null) {
    this.taskGraph = graph;
    this.taskTracker = t;
    // The agent's "done" is a report, not a check: its task waits in review
    // while the next one goes on.
    t?.setReviewUnblocks(true);
  }
  /** Only terminal execution can finish or reopen a session, never draft review. */
  syncExecutionPhase(): void {
    const builder = this.builder;
    if (!builder || !this.taskTracker) return;
    const { completed, total } = this.taskTracker.getProgress();
    if (total === 0) return;
    if (completed === total && builder.getPhase() === 'executing') {
      builder.markDone();
    } else if (completed < total && builder.getPhase() === 'done') {
      builder.rewindTo('executing');
    } else {
      return;
    }
    this.phaseStartTime = Date.now();
  }

  getTaskGraphId(): string | null {
    return this.taskGraph?.id ?? null;
  }
  getTaskGraph(): TaskGraph | null {
    return this.taskGraph;
  }
  getSessionStartTime(): number {
    return this.sessionStartTime;
  }
  setSessionStartTime(t: number) {
    this.sessionStartTime = t;
  }
  setPhaseStartTime(t: number) {
    this.phaseStartTime = t;
  }
  getPhaseStartTime(): number {
    return this.phaseStartTime;
  }
  getSessionElapsed(): number {
    return Date.now() - this.sessionStartTime;
  }
  getPhaseElapsed(): number {
    return Date.now() - this.phaseStartTime;
  }
  getVersioning(): SpecVersioning {
    if (this.versioning === null) this.versioning = new SpecVersioning();
    return this.versioning;
  }

  /** Drain fire-and-forget tracker writes before deleting or replacing the store. */
  async flushTaskWrites(): Promise<void> {
    await this.taskTracker?.flushPersistence();
    await this.taskStore?.flush?.();
  }

  clearTaskState(): void {
    this.taskStore = null;
    this.taskTracker = null;
    this.taskGraph = null;
  }

  getContext(): string | null {
    if (!this.builder) return null;
    const session = this.builder.getSession();
    if (session.phase === 'done') return null;
    return this.builder.getAIPrompt();
  }

  getPhase(): AISpecPhase | null {
    return this.builder?.getPhase() ?? null;
  }
}

/** Process-lifetime singleton — used when no Context is available (CLI single-session mode). */
export const sddState = new SDDState();

/**
 * Get or create the SDD state for the current session.
 * Uses ctx.meta so each concurrent browser/REPL session has isolated state.
 */
export function getSessionState(ctx: Context | undefined): SDDState {
  if (!ctx) return sddState;
  let state = ctx.meta[SDD_META_KEY] as SDDState | undefined;
  if (!state) {
    state = new SDDState();
    ctx.meta[SDD_META_KEY] = state;
  }
  return state;
}
