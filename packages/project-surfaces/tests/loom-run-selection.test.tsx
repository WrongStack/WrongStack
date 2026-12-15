// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { LoomSurface } from '../src/loom/LoomSurface';
import { applyLoomFrame, resetLoomStore } from '../src/loom/loom-store';

const send = vi.fn();
vi.mock('../src/host', () => ({
  useSurfaceHost: () => ({ useConnected: () => true }),
  surfaceClient: () => ({ send }),
}));
vi.mock('../src/loom/LoomGraph', () => ({ LoomGraph: () => null }));

it('opens each cached run at its live position while preserving replay for updates to the same run', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const runs = ['first', 'second'].map((runId) => ({
    runId,
    pipelineId: `${runId}-pipeline`,
    status: 'running',
    live: true,
    trigger: { kind: 'manual' },
    createdAt: '',
    updatedAt: '',
  }));
  const graph = { entry: 'step', nodes: [{ id: 'step', type: 'check' }], edges: [] };
  const publishSnapshot = (run: (typeof runs)[number], last: number) => {
    applyLoomFrame({
      type: 'loom.run.snapshot',
      payload: {
        run,
        graph,
        events: [1, 2, last].map((seq) => ({ seq, at: '', type: 'run.started' })),
      },
    });
  };
  const openRun = (runId: string) =>
    applyLoomFrame({
      type: 'loom.run.action',
      payload: { ok: true, action: 'start', runId, message: 'started' },
    });
  const timeline = () =>
    container.querySelector<HTMLInputElement>('[data-testid="loom-timeline"] input')!;

  try {
    const [first, second] = runs as [(typeof runs)[number], (typeof runs)[number]];
    applyLoomFrame({
      type: 'loom.state',
      payload: { available: true, runs, library: [], approvals: [] },
    });
    publishSnapshot(first, 3);
    publishSnapshot(second, 4);
    await act(() => root.render(<LoomSurface />));
    await act(() => openRun(first.runId));
    expect(timeline().value).toBe('3');

    await act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        timeline(),
        '2',
      );
      timeline().dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(timeline().value).toBe('2');
    await act(() => publishSnapshot(first, 5));
    expect(timeline().value).toBe('2');

    await act(() => openRun(second.runId));
    expect(container.querySelector('h2')?.textContent).toBe('second-pipeline');
    expect(timeline().value).toBe('4');

    await act(() => openRun(first.runId));
    expect(timeline().value).toBe('5');

    await act(() =>
      applyLoomFrame({
        type: 'loom.run.event',
        payload: {
          runId: first.runId,
          event: {
            seq: 6,
            at: '',
            type: 'run.finished',
            status: 'success',
            output: { verdict: 'ready' },
          },
        },
      }),
    );
    expect(container.querySelector('pre')?.textContent).toContain('"verdict": "ready"');
    await act(() =>
      applyLoomFrame({
        type: 'loom.run.event',
        payload: {
          runId: first.runId,
          event: { seq: 7, at: '', type: 'run.retried', node: 'step' },
        },
      }),
    );
    expect(container.querySelector('pre')).toBeNull();
    await act(() =>
      applyLoomFrame({
        type: 'loom.run.event',
        payload: {
          runId: first.runId,
          event: {
            seq: 8,
            at: '',
            type: 'approval.requested',
            request: { node: 'step', options: ['ship it'] },
          },
        },
      }),
    );
    await act(() =>
      container.querySelector<HTMLButtonElement>('[data-testid="loom-approval"] button')?.click(),
    );
    expect(send).toHaveBeenCalledWith({
      type: 'loom.run.approve',
      payload: { runId: first.runId, choice: 'ship it', approvalSeq: 8 },
    });
  } finally {
    await act(() => root.unmount());
    resetLoomStore();
    container.remove();
    vi.unstubAllGlobals();
  }
});
