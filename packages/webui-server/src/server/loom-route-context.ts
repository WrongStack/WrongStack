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
  /** True when a chat sessionId names a conversation this server serves. */
  hasConversation?: (sessionId: string) => boolean;
  /**
   * Send one frame to the connections displaying that conversation (never a
   * broadcast). Used to push a chat's Loom state when one of its runs moves;
   * without it, clients keep polling.
   */
  sendToConversation?:
    | ((sessionId: string, message: { type: string; payload: unknown }) => void)
    | undefined;
  /**
   * The session this connection is currently on. Chat requests must name it,
   * so one conversation cannot reach another's runs or approvals by naming it.
   * Hosts that serve several tabs per socket may omit it.
   */
  currentSessionId?: (() => string | undefined) | undefined;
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
