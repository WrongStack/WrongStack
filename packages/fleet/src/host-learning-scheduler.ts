/**
 * Learning optimization scheduler and dispatch classifier for MultiAgentHost.
 *
 * @module fleet/host-learning-scheduler
 */

import {
  LearningOptimizationScheduler,
  type LearningOptimizerLlm,
  listProjectAgentRoles,
  resolveAutoOptimizePolicy,
  SHARED_LEARNED_ROLE,
  summarizeDispatchLog,
} from '@wrongstack/agent-catalog';
import type { Config } from '@wrongstack/contracts/types';
import { type DispatchClassifier, resolveSubagentModelTarget } from '@wrongstack/coordination';
import { makeDispatchClassifier, withDispatchOutcomes } from './dispatch-classifier.js';
import { buildHostSubagentProvider } from './host-provider.js';
import type { MultiAgentDeps } from './host-types.js';

export class HostLearningScheduler {
  private learningOptimizer: LearningOptimizationScheduler | null = null;
  private learningSwept = false;
  private disposed = false;

  constructor(private readonly deps: MultiAgentDeps) {}

  getOptimizer(): LearningOptimizationScheduler | null {
    if (this.disposed) return null;
    const settings = this.deps.configStore.get().fleet?.learning?.autoOptimize;
    if (settings?.enabled === false) return null;
    if (!this.learningOptimizer) {
      this.learningOptimizer = new LearningOptimizationScheduler({
        projectRoot: this.deps.projectRoot,
        getPolicy: () =>
          resolveAutoOptimizePolicy(this.deps.configStore.get().fleet?.learning?.autoOptimize),
        getLlm: () => this.resolveOptimizerLlm(),
        onEvent: (event) => {
          this.deps.events.emit('agent.learning.optimized', {
            sessionId: this.deps.session.id,
            role: event.role,
            trigger: event.trigger,
            status: event.result?.status ?? 'failed',
            skills: event.result?.skills ?? [],
            ...(event.error ? { error: event.error } : {}),
          });
        },
      });
    }
    return this.learningOptimizer;
  }

  notifyCaptured(role: string): void {
    this.getOptimizer()?.notifyCaptured(role);
  }

  sweep(): void {
    if (this.disposed || this.learningSwept) return;
    this.learningSwept = true;
    if (this.deps.configStore.get().fleet?.learning?.autoOptimize?.sweepOnStart === false) return;
    try {
      // The shared cross-role buffer is excluded from `listProjectAgentRoles`
      // (it is a pseudo-role, never roster-reachable), but it still warrants
      // the same consolidation pass — append it explicitly; eligibility
      // re-checks that it actually has entries.
      this.getOptimizer()?.sweep([
        ...listProjectAgentRoles(this.deps.projectRoot),
        SHARED_LEARNED_ROLE,
      ]);
    } catch {
      // A sweep is an optimization, never a startup dependency.
    }
  }

  async classifyDispatch(
    task: string,
    candidates: Parameters<DispatchClassifier>[1],
  ): Promise<{ role: string; reason?: string | undefined } | null> {
    if (this.disposed) return null;
    try {
      const config = this.deps.configStore.get() as Config;
      const target = resolveSubagentModelTarget(config, 'dispatcher');
      const providerId = target?.provider ?? config.provider;
      const model = target?.model ?? config.model;
      if (!providerId || !model) return null;
      const provider = await buildHostSubagentProvider(this.deps, config, providerId, model);
      if (this.disposed) return null;
      // Close the routing feedback loop: the classifier sees each candidate's
      // graded task history from the dispatch log, not just its summary. The
      // log is bounded (1 MiB rotation) and this path only runs on ambiguous
      // dispatches, so a fresh read per call is cheap and never stale.
      const summary = summarizeDispatchLog(this.deps.projectRoot);
      const enriched = withDispatchOutcomes(candidates, summary.roles);
      return await makeDispatchClassifier({ config, provider: provider as never, model })(
        task,
        enriched,
      );
    } catch {
      return null;
    }
  }

  async resolveOptimizerLlm(): Promise<LearningOptimizerLlm | undefined> {
    if (this.disposed) return undefined;
    try {
      const config = this.deps.configStore.get() as Config;
      const target = resolveSubagentModelTarget(config, 'memory-curator');
      const providerId = target?.provider ?? config.provider;
      const model = target?.model ?? config.model;
      if (!providerId || !model) return undefined;
      const provider = await buildHostSubagentProvider(this.deps, config, providerId, model);
      if (this.disposed) return undefined;
      return { provider, model };
    } catch {
      return undefined;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.learningOptimizer?.dispose();
    this.learningOptimizer = null;
  }
}
