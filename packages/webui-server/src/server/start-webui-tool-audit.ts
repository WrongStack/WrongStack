import { type Container, type EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Config } from '@wrongstack/contracts/types';
import { resolveWstackPaths, toErrorMessage } from '@wrongstack/core/utils';
import { type ToolAuditWiring, wireToolAuditLog } from '@wrongstack/runtime/tool-audit';
import type { WebUIOptions } from './types.js';

export interface StandaloneToolAuditInput {
  opts: Pick<WebUIOptions, 'services'>;
  /** The bus every tab's agent emits on. */
  events: EventBus;
  /**
   * The project of the session a call belongs to, read at each call: tabs can
   * sit in different projects, and each project keeps its own sidecars.
   */
  getSessionProjectRoot: (sessionId: string) => string;
  wpaths: { globalRoot: string };
  getConfig: () => Pick<Config, 'session'>;
  container: Pick<Container, 'safeResolve'>;
  logger: { warn: (message: string) => void };
}

/**
 * The standalone host's tool audit recorder (`session.toolAudit`), the same one
 * the CLI host wires at boot. The desktop engine is this host.
 *
 * A caller that hands `startWebUI` its own EventBus (`opts.services.events`)
 * owns that bus's producers, as with Chronicle, so nothing is wired here.
 */
export function wireStandaloneToolAudit(
  input: StandaloneToolAuditInput,
): ToolAuditWiring | undefined {
  if (input.opts.services?.events) return undefined;
  try {
    return wireToolAuditLog({
      events: input.events,
      sessionsDir: (sessionId) =>
        resolveWstackPaths({
          projectRoot: input.getSessionProjectRoot(sessionId),
          globalRoot: input.wpaths.globalRoot,
        }).projectSessions,
      getConfig: input.getConfig,
      scrubber: input.container.safeResolve(TOKENS.SecretScrubber),
      logger: input.logger,
    });
  } catch (error) {
    // An optional audit trail must never stop the host from booting.
    input.logger.warn(`tool audit: not wired (${toErrorMessage(error)})`);
    return undefined;
  }
}
