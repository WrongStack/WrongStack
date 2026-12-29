import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  handleTechStackJobCancelled,
  handleTechStackJobFailed,
  handleTechStackJobProgress,
  handleTechStackJobStarted,
  handleTechStackReportReady,
  handleTechStackResearchPartial,
  handleTechStackSnapshotUpdated,
  handleTechStackWorkspaceCompleted,
  techStackHandlerMap,
} from '../../src/hooks/ws-handlers/techstack-handlers';
import { useTechStackStore } from '../../src/stores/techstack-store';

function msg(type: string, payload: unknown) {
  return { type, payload } as never;
}

const store = () => useTechStackStore.getState();

describe('techstack ws-handler map', () => {
  beforeEach(() => {
    store().clear();
    useTechStackStore.setState({
      job: null,
      snapshot: null,
      stale: false,
      reportId: null,
      error: null,
    } as never);
  });

  it('registers a handler for every techstack wire type', () => {
    expect(Object.keys(techStackHandlerMap).sort()).toEqual(
      [
        'techstack.job.cancelled',
        'techstack.job.failed',
        'techstack.job.progress',
        'techstack.job.started',
        'techstack.report.ready',
        'techstack.research.partial',
        'techstack.snapshot.updated',
        'techstack.workspace.completed',
      ].sort(),
    );
  });

  it('wires each map entry to its exported handler', () => {
    expect(techStackHandlerMap['techstack.job.started']).toBe(handleTechStackJobStarted);
    expect(techStackHandlerMap['techstack.job.progress']).toBe(handleTechStackJobProgress);
    expect(techStackHandlerMap['techstack.workspace.completed']).toBe(
      handleTechStackWorkspaceCompleted,
    );
    expect(techStackHandlerMap['techstack.snapshot.updated']).toBe(handleTechStackSnapshotUpdated);
    expect(techStackHandlerMap['techstack.report.ready']).toBe(handleTechStackReportReady);
    expect(techStackHandlerMap['techstack.research.partial']).toBe(handleTechStackResearchPartial);
    expect(techStackHandlerMap['techstack.job.failed']).toBe(handleTechStackJobFailed);
    expect(techStackHandlerMap['techstack.job.cancelled']).toBe(handleTechStackJobCancelled);
  });

  // ── job.started ───────────────────────────────────────────────────────────

  describe('techstack.job.started', () => {
    it.each(['inventory', 'analyze'] as const)('starts a %s job', (kind) => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobStarted: spy } as never);
      handleTechStackJobStarted(msg('techstack.job.started', { jobId: 'j1', kind }));
      expect(spy).toHaveBeenCalledWith('j1', kind, undefined);
    });

    it('forwards valid depth and model options from the wire', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobStarted: spy } as never);
      handleTechStackJobStarted(
        msg('techstack.job.started', {
          jobId: 'j1',
          kind: 'analyze',
          depth: 'enrich',
          model: 'provider/model',
        }),
      );
      expect(spy).toHaveBeenCalledWith('j1', 'analyze', {
        depth: 'enrich',
        model: 'provider/model',
      });
    });

    it('does not forward invalid optional depth or model', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobStarted: spy } as never);
      handleTechStackJobStarted(
        msg('techstack.job.started', { jobId: 'j1', kind: 'analyze', depth: 'unknown', model: '' }),
      );
      expect(spy).toHaveBeenCalledWith('j1', 'analyze', undefined);
    });

    it.each([
      ['no jobId', { kind: 'inventory' }],
      ['no kind', { jobId: 'j1' }],
      ['empty jobId', { jobId: '', kind: 'inventory' }],
      ['empty payload', {}],
    ])('ignores a frame with %s', (_label, payload) => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobStarted: spy } as never);
      handleTechStackJobStarted(msg('techstack.job.started', payload));
      expect(spy).not.toHaveBeenCalled();
    });
  });

  // ── job.progress ──────────────────────────────────────────────────────────

  describe('techstack.job.progress', () => {
    it('forwards a well-formed progress frame', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobProgress: spy } as never);
      handleTechStackJobProgress(
        msg('techstack.job.progress', {
          jobId: 'j1',
          phase: 'scanning',
          completed: 3,
          total: 10,
        }),
      );
      expect(spy).toHaveBeenCalledWith('j1', { phase: 'scanning', completed: 3, total: 10 });
    });

    it('accepts a zero-progress frame', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobProgress: spy } as never);
      handleTechStackJobProgress(
        msg('techstack.job.progress', { jobId: 'j1', phase: 'start', completed: 0, total: 0 }),
      );
      expect(spy).toHaveBeenCalledWith('j1', { phase: 'start', completed: 0, total: 0 });
    });

    it.each([
      ['no jobId', { phase: 'p', completed: 1, total: 2 }],
      ['no phase', { jobId: 'j1', completed: 1, total: 2 }],
      ['non-numeric completed', { jobId: 'j1', phase: 'p', completed: '1', total: 2 }],
      ['non-numeric total', { jobId: 'j1', phase: 'p', completed: 1, total: null }],
      ['NaN completed', { jobId: 'j1', phase: 'p', completed: Number.NaN, total: 2 }],
      [
        'Infinite total',
        { jobId: 'j1', phase: 'p', completed: 1, total: Number.POSITIVE_INFINITY },
      ],
      ['missing counters', { jobId: 'j1', phase: 'p' }],
    ])('ignores a frame with %s', (_label, payload) => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobProgress: spy } as never);
      handleTechStackJobProgress(msg('techstack.job.progress', payload));
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('techstack.research.partial', () => {
    it('forwards a dependency-scoped partial, including zero counters', () => {
      handleTechStackResearchPartial(
        msg('techstack.research.partial', { dependencyId: 'dep-1', completed: 0, total: 3 }),
      );
      expect(store().deepDivePartial).toEqual({
        dependencyId: 'dep-1',
        status: 'researching',
        completed: 0,
        total: 3,
      });
    });

    it.each([
      ['no dependency id', { completed: 1, total: 3 }],
      ['non-numeric completed', { dependencyId: 'dep-1', completed: '1', total: 3 }],
      ['non-finite total', { dependencyId: 'dep-1', completed: 1, total: Number.NaN }],
    ])('ignores a partial with %s', (_label, payload) => {
      handleTechStackResearchPartial(msg('techstack.research.partial', payload));
      expect(store().deepDivePartial).toBeNull();
    });
  });

  // ── remaining events ──────────────────────────────────────────────────────

  describe('techstack.workspace.completed', () => {
    it('forwards the workspace id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ workspaceCompleted: spy } as never);
      handleTechStackWorkspaceCompleted(
        msg('techstack.workspace.completed', { workspaceId: 'w1' }),
      );
      expect(spy).toHaveBeenCalledWith('w1');
    });

    it('ignores a frame with no workspace id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ workspaceCompleted: spy } as never);
      handleTechStackWorkspaceCompleted(msg('techstack.workspace.completed', {}));
      handleTechStackWorkspaceCompleted(msg('techstack.workspace.completed', { workspaceId: '' }));
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('techstack.snapshot.updated', () => {
    const frame = msg('techstack.snapshot.updated', { jobId: 'j1', snapshotId: 's2' });
    beforeEach(() => useTechStackStore.setState(useTechStackStore.getInitialState(), true));
    afterEach(() => vi.unstubAllGlobals());

    it('reads the snapshot over HTTP and ends its job', async () => {
      const snapshot = { id: 's2', jobId: 'j1' };
      const fetchMock = vi.fn(async () => new Response(JSON.stringify({ snapshot, stale: true })));
      vi.stubGlobal('fetch', fetchMock);
      useTechStackStore.getState().jobStarted('j1', 'analyze');
      await handleTechStackSnapshotUpdated(frame);
      expect(fetchMock).toHaveBeenCalledWith('/api/techstack/snapshot');
      expect(useTechStackStore.getState()).toMatchObject({
        snapshot,
        stale: true,
        loading: false,
        activeJob: { id: 'j1', status: 'completed' },
      });
    });

    it('says so when the snapshot cannot be read, and still ends the job', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('', { status: 503 })),
      );
      useTechStackStore.getState().jobStarted('j1', 'analyze');
      await handleTechStackSnapshotUpdated(frame);
      expect(useTechStackStore.getState().error).toContain('503');
      expect(useTechStackStore.getState().activeJob?.status).toBe('completed');
    });

    it('ignores a frame that names no job', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      await handleTechStackSnapshotUpdated(msg('techstack.snapshot.updated', {}));
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('techstack.report.ready', () => {
    it('forwards the report id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ reportReady: spy } as never);
      handleTechStackReportReady(msg('techstack.report.ready', { reportId: 'r1' }));
      expect(spy).toHaveBeenCalledWith('r1');
    });

    it('ignores a frame with no report id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ reportReady: spy } as never);
      handleTechStackReportReady(msg('techstack.report.ready', {}));
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('techstack.job.failed', () => {
    it('forwards the server error', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobFailed: spy } as never);
      handleTechStackJobFailed(msg('techstack.job.failed', { jobId: 'j1', error: 'boom' }));
      expect(spy).toHaveBeenCalledWith('j1', 'boom');
    });

    it('substitutes a generic message when the server sends none', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobFailed: spy } as never);
      handleTechStackJobFailed(msg('techstack.job.failed', { jobId: 'j1' }));
      expect(spy).toHaveBeenCalledWith('j1', 'TechStack job failed');
    });

    it('ignores a frame with no job id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobFailed: spy } as never);
      handleTechStackJobFailed(msg('techstack.job.failed', { error: 'boom' }));
      expect(spy).not.toHaveBeenCalled();
    });
  });

  describe('techstack.job.cancelled', () => {
    it('forwards the job id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobCancelled: spy } as never);
      handleTechStackJobCancelled(msg('techstack.job.cancelled', { jobId: 'j1' }));
      expect(spy).toHaveBeenCalledWith('j1');
    });

    it('ignores a frame with no job id', () => {
      const spy = vi.fn();
      useTechStackStore.setState({ jobCancelled: spy } as never);
      handleTechStackJobCancelled(msg('techstack.job.cancelled', {}));
      expect(spy).not.toHaveBeenCalled();
    });
  });
});
