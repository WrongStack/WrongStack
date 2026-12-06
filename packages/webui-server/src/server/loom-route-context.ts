import type { Logger } from '@wrongstack/contracts/types';
import type { TrustBoundary } from '@wrongstack/core/security';
import type { LoomBroadcast } from './loom-host.js';
import { type CatalogReader, type ListModels, modelsByProvider } from './loom-library-host.js';

/** What the `loom.*` family needs from its host server. */
export interface LoomRouteContext {
  getProjectRoot: () => string;
  /** Project-wide push (never session-stamped). */
  broadcast: LoomBroadcast;
  trustBoundary: TrustBoundary;
  logger?: Logger | undefined;
  /** Saved providers and their models, for the editor's model pickers. */
  listModels?: ListModels | undefined;
}

/**
 * The model pickers' list from the provider service. Its handlers object is
 * the whole service; its declared type names only the mutations, so the
 * catalog reader is looked up and an absent one gives an empty list.
 */
export function listModelsFrom(handlers: unknown): ListModels {
  return () =>
    (
      (handlers as Partial<CatalogReader> | undefined)?.collectFallbackCandidates?.() ??
      Promise.resolve([])
    ).then(modelsByProvider);
}
