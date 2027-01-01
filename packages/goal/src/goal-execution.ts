import type { Usage } from '@wrongstack/contracts/types';
import { goalBudgetExceeded, goalUsageTokens } from './goal-budget.js';
import { transitionGoalRun } from './goal-run-state.js';
import type { PhaseOrchestrator } from './phase-orchestrator.js';
import type { PhaseOrchestratorOptions } from './phase-orchestrator-types.js';
import type { PhaseGraph } from './types.js';

type Model = { providerId: string; model: string };
export type GoalUsageReporter = (usage: Usage, model: Model) => void;
export type GoalPricer = (usage: Usage, model: Model) => Promise<number | null>;

/** A single admission ledger per execution. Usage belongs to the graph, not the host. */
export class GoalExecution {
  readonly orchestrator: PhaseOrchestrator;
  private pricing = Promise.resolve();
  private lastTick = Date.now();
  private readonly usage;
  stopReason: string | undefined;

  constructor(
    Orchestrator: typeof PhaseOrchestrator,
    private readonly graph: PhaseGraph,
    options: Omit<PhaseOrchestratorOptions, 'graph'>,
    private readonly price?: GoalPricer,
  ) {
    this.usage = graph.budgetUsage ??= { tasks: 0, elapsedMs: 0 };
    this.usage.tokens ??= 0;
    if (graph.runError?.startsWith('Budget reached')) graph.runError = undefined;
    const { ctx } = options;
    this.orchestrator = new Orchestrator({
      ...options,
      graph,
      // A budget stop never cancels a different already admitted task.
      ...(graph.budget ? { maxConcurrentPhases: 1, maxConcurrentTasks: 1 } : {}),
      ctx: {
        ...ctx,
        executeTask: async (...args) => {
          await this.admit(ctx, 'task', args[3]);
          return ctx.executeTask(...args);
        },
        repairGoal:
          ctx.repairGoal &&
          (async (...args) => {
            await this.admit(ctx, 'repair');
            return (await ctx.repairGoal?.(...args)) ?? '';
          }),
      },
    });
  }

  /**
   * Count one more agent against the budget, or throw when it is used up. A
   * refused task stops the run; a refused repair leaves it to fail with what
   * the final check found.
   */
  private async admit(
    ctx: PhaseOrchestratorOptions['ctx'],
    kind: 'task' | 'repair',
    signal?: AbortSignal | undefined,
  ): Promise<void> {
    const { graph } = this;
    const stopRun = (reason: string): void => {
      if (kind === 'repair') return;
      graph.runError = this.stopReason = reason;
      this.orchestrator.stop();
    };
    await this.pricing;
    this.tick();
    const reason =
      goalBudgetExceeded(graph.budget, this.usage) ??
      (graph.budget?.maxCostUsd !== undefined && !this.price
        ? 'Budget reached: provider pricing is unavailable on this host.'
        : undefined);
    if (reason) {
      stopRun(reason);
      throw new Error(reason);
    }
    signal?.throwIfAborted();
    this.usage.tasks++;
    if (!graph.budget || !ctx.onTaskAdmission) return;
    try {
      await ctx.onTaskAdmission();
    } catch (error) {
      this.usage.tasks--;
      stopRun('Could not save budget usage. Reload before resuming.');
      throw error;
    }
    signal?.throwIfAborted();
  }

  readonly report: GoalUsageReporter = (usage, model) => {
    this.usage.tokens = (this.usage.tokens ?? 0) + goalUsageTokens(usage);
    this.pricing = this.pricing.then(async () => {
      let cost: number | null | undefined = null;
      try {
        cost = await this.price?.(usage, model);
      } catch {
        cost = null;
      }
      if (cost == null || !Number.isFinite(cost) || cost < 0)
        this.usage.unpricedResponses = (this.usage.unpricedResponses ?? 0) + 1;
      else this.usage.costUsd = (this.usage.costUsd ?? 0) + cost;
    });
  };

  private tick(): void {
    const now = Date.now();
    this.usage.elapsedMs += Math.max(0, now - this.lastTick);
    this.lastTick = now;
  }

  async start(): Promise<void> {
    const graph = this.graph;
    if (!transitionGoalRun(graph, 'running'))
      throw new Error('Goal cannot start from ' + graph.runState);
    this.lastTick = Date.now();
    try {
      await this.orchestrator.start();
      if (this.stopReason) transitionGoalRun(graph, 'stopped');
      else if (graph.failedPhaseIds.length || graph.finalVerification?.status === 'failed')
        transitionGoalRun(graph, 'failed');
      else if (graph.completedAt !== undefined) transitionGoalRun(graph, 'completed');
    } catch (error) {
      if (graph.runState !== 'stopped')
        transitionGoalRun(graph, this.stopReason ? 'stopped' : 'failed');
      throw error;
    } finally {
      this.tick();
      await this.pricing;
    }
  }
}
