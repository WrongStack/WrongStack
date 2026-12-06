import { LoomSurface } from '@wrongstack/project-surfaces/loom/LoomSurface';
import { bindLoomFrames, resetLoomStore } from '@wrongstack/project-surfaces/loom/loom-store';
import { memo, useEffect, useMemo } from 'react';
import { desktopSurfaceHost } from './desktop-surface-host';
import { type EngineHttp, retryWhileUnavailable } from './engine-http';
import { backendStream } from './engine-stream';
import { journalTail } from './journal-tail';
import { LoomCodeEditor } from './LoomCodeEditor';
import { SurfaceFrame, useSurfaceConfirm } from './SurfaceFrame';

/**
 * A project's Loom pipelines: the WebUI's own surface (runs with their live
 * graph, approvals, the library and its start form) on this project's engine.
 */
export const ProjectLoom = memo(function ProjectLoom({
  projectId,
  http,
}: {
  projectId: string;
  http: EngineHttp;
}) {
  const confirm = useSurfaceConfirm();
  const surface = useMemo(() => {
    const base = desktopSurfaceHost(
      backendStream('project', projectId),
      journalTail(projectId),
      retryWhileUnavailable(http),
      confirm.confirm,
    );
    return { ...base, host: { ...base.host, CodeEditor: LoomCodeEditor } };
  }, [projectId, http, confirm.confirm]);

  // The store is module state: a project shows only its own runs.
  useEffect(() => {
    resetLoomStore();
    const detach = surface.attach();
    const unbind = bindLoomFrames(surface.host.getClient().on);
    return () => {
      unbind();
      detach();
    };
  }, [surface]);

  return (
    <SurfaceFrame host={surface.host} confirm={confirm} fill>
      <LoomSurface />
    </SurfaceFrame>
  );
});
