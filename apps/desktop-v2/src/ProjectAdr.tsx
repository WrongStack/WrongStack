import { AdrWorkspace } from '@wrongstack/project-surfaces/adr/AdrWorkspace';
import type { AdrClient } from '@wrongstack/project-surfaces/adr/adr-model';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { desktopSurfaceHost } from './desktop-surface-host';
import { runEngineText } from './engine-command-run';
import type { EngineHttp } from './engine-http';
import type { EngineCommand } from './engine-operations';
import { backendStream } from './engine-stream';
import { journalTail } from './journal-tail';
import { SurfaceFrame, useSurfaceConfirm } from './SurfaceFrame';
import { surfaceI18n } from './surface-i18n';

/** The project engine's `/adr` command, as the shared surface's client. */
export function engineAdrClient(
  command: EngineCommand | undefined,
  unavailable: string,
): AdrClient {
  return {
    async run(args) {
      if (!command) throw new Error(unavailable);
      const reply = await runEngineText(command, 'adr', args);
      if (reply.error) throw new Error(reply.error);
      return reply.text;
    },
  };
}

/**
 * The project's Architecture Decision Records: the WebUI's own register (pending proposals,
 * search and status filters, review with a written reason, proposals, replacements, checks,
 * revision history, import and export), running on this project's engine.
 */
export function ProjectAdr({
  projectId,
  http,
  command,
}: {
  projectId: string;
  http: EngineHttp;
  command?: EngineCommand | undefined;
}) {
  const { t } = useTranslation('activity', { i18n: surfaceI18n });
  const confirm = useSurfaceConfirm();
  // The register talks to the engine through `/adr` alone, so the frame's host is never attached
  // to the project journal (nothing here listens to it).
  const host = useMemo(
    () =>
      desktopSurfaceHost(
        backendStream('project', projectId),
        journalTail(projectId),
        http,
        confirm.confirm,
      ).host,
    [projectId, http, confirm.confirm],
  );
  const unavailable = t('adr.inboxUnavailable');
  const client = useMemo(() => engineAdrClient(command, unavailable), [command, unavailable]);
  return (
    <SurfaceFrame host={host} confirm={confirm}>
      <AdrWorkspace client={client} scopeKey={projectId} />
    </SurfaceFrame>
  );
}
