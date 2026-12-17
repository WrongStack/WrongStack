import { type Container, type EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Logger, MemoryPort, SessionStore } from '@wrongstack/contracts/types';
import type { WstackPaths } from '@wrongstack/core/utils';
import { wireToolAuditLog } from '@wrongstack/runtime/tool-audit';
import { setupCliGovernance } from '../cli-main-helpers.js';

interface SetupReplayAndGovernanceOptions {
  flags: Record<string, string | boolean>;
  container: Container;
  wpaths: WstackPaths;
  projectRoot: string;
  session: { id: string };
  sessionRef: { current: { id: string } | undefined };
  logger: Logger;
  events: EventBus;
  planPath: string;
  sessionStore: SessionStore;
  context: { meta: Record<string, unknown> };
  traceId?: string | undefined;
  memoryStore: MemoryPort;
}

export async function setupReplayAndGovernance({
  flags,
  container,
  wpaths,
  projectRoot,
  session,
  sessionRef,
  logger,
  events,
  planPath,
  sessionStore,
  context,
  traceId,
  memoryStore,
}: SetupReplayAndGovernanceOptions) {
  const replayFlag = flags['replay'];
  const recordFlag = flags['record'];
  if (typeof replayFlag === 'string' || recordFlag === true) {
    const { bindReplayToContainer } = await import('./replay.js');
    const mode = recordFlag === true ? 'record' : 'replay';
    bindReplayToContainer({
      container,
      wpaths,
      sessionId: typeof replayFlag === 'string' ? replayFlag : () => sessionRef.current?.id ?? '',
      mode,
      logger,
    });
    logger.info(
      `replay: ProviderRunner bound in '${mode}' mode for session ${
        typeof replayFlag === 'string' ? replayFlag : session.id
      }`,
    );
  }

  // Off unless `session.toolAudit` is set; read per call from the live store.
  // An optional audit trail must never stop the session from booting.
  try {
    wireToolAuditLog({
      events,
      sessionsDir: wpaths.projectSessions,
      getConfig: () => container.safeResolve(TOKENS.ConfigStore)?.get() ?? {},
      scrubber: container.safeResolve(TOKENS.SecretScrubber),
      logger,
    });
  } catch (error) {
    logger.warn?.(`tool audit: not wired (${error instanceof Error ? error.message : error})`);
  }

  const governanceHandle = await setupCliGovernance({
    projectRoot,
    projectId: wpaths.projectSlug ?? '',
    sessionId: session.id,
    contextMeta: context.meta,
    logger,
    events,
    planPath,
    captureWorkspaceCheckpoint: async () =>
      sessionStore.captureWorkspaceCheckpoint?.(session.id, 0),
  });

  if (traceId) {
    memoryStore.withTraceId(traceId);
  }

  return { governanceHandle };
}
