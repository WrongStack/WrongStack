import type { TechStackEngine, TechStackStore } from '@wrongstack/techstack';
import { generateProjectSlug } from './projects-manifest.js';

export interface TechStackRuntime {
  store: TechStackStore;
  engine: TechStackEngine;
  runningJobs: Map<string, AbortController>;
}

/** The TechStack store and engine of one server, opened on the first request that needs them. */
export function createTechStackRuntime(projectRoot: string | undefined) {
  let runtime: Promise<TechStackRuntime> | null = null;
  return {
    async get(): Promise<TechStackRuntime> {
      if (!projectRoot) throw new Error('Project root not configured');
      runtime ??= import('@wrongstack/techstack').then(({ TechStackEngine, TechStackStore }) => {
        const store = new TechStackStore({ projectSlug: generateProjectSlug(projectRoot) });
        return { store, engine: new TechStackEngine(store), runningJobs: new Map() };
      });
      const opening = runtime;
      return opening.catch((error: unknown) => {
        // The next request tries again: a kept failure disabled TechStack until a restart.
        if (runtime === opening) runtime = null;
        throw error;
      });
    },
    close(): void {
      void runtime
        ?.then(({ store, runningJobs }) => {
          for (const controller of runningJobs.values()) controller.abort();
          runningJobs.clear();
          store.close();
        })
        .catch(() => undefined);
    },
  };
}
