import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TechStackView } from '../../src/components/TechStackView';
import { FindingsPanel } from '../../src/components/TechStackView/FindingsPanel';
import { downloadReport } from '../../src/components/TechStackView/shared';
import { WS_HANDLERS } from '../../src/hooks/ws-handlers';
import type { TechStackFinding, TechStackSnapshot } from '../../src/stores/techstack-store';
import { useTechStackStore } from '../../src/stores/techstack-store';

const store = () => useTechStackStore.getState();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const send = (type: 'started' | 'progress' | 'failed', payload: unknown) =>
  act(async () => {
    const name = `techstack.job.${type}` as const;
    WS_HANDLERS[name]?.({ type: name, payload } as never);
  });
const snapshot = (extra: Partial<TechStackSnapshot> = {}): TechStackSnapshot => ({
  id: 's1',
  jobId: 'old',
  projectId: 'p',
  targetRoot: '/r',
  fingerprint: 'f',
  createdAt: '2026-12-01T10:00:00.123Z',
  workspaces: [],
  dependencies: [],
  findings: [],
  coverage: 'full',
  adapterVersion: '1',
  ...extra,
});
const cancelButton = () => screen.queryByRole('button', { name: /cancel/i });

/** Serve the saved snapshot; `routes` answers the rest by URL ending. */
function serve(
  saved: () => TechStackSnapshot | null,
  routes: Record<string, () => Response | Promise<Response>> = {},
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/snapshot')) {
        const current = saved();
        return json({ snapshot: current, stale: false }, current ? 200 : 404);
      }
      const route = Object.keys(routes).find((end) => url.endsWith(end));
      return route ? routes[route]!() : json({ available: false, model: null, candidates: [] });
    }),
  );
}

beforeEach(() => {
  store().clear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  store().clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TechStack jobs on screen', () => {
  it.each([
    ['an earlier snapshot', snapshot()],
    ['no snapshot yet', null],
  ])('keeps a running job cancellable after reading %s', async (_label, saved) => {
    serve(() => saved);
    store().jobStarted('j1', 'analyze');
    render(<TechStackView />);
    await settle();
    expect(cancelButton()).not.toBeNull();
    expect(store().activeJob?.status).toBe('queued');
  });

  it("ends the job when the snapshot read is that job's result", async () => {
    serve(() => snapshot({ id: 's2', jobId: 'j1' }));
    store().jobStarted('j1', 'analyze');
    render(<TechStackView />);
    await settle();
    expect(cancelButton()).toBeNull();
    expect(store().activeJob?.status).toBe('completed');
  });

  it("does not end a job with another job's result", () => {
    store().jobStarted('j2', 'analyze');
    store().setSnapshot(snapshot({ id: 's2', jobId: 'j1' }));
    expect(store().activeJob?.status).toBe('queued');
  });

  it('keeps what the socket already said when the start reply arrives last', async () => {
    let reply!: (response: Response) => void;
    serve(() => snapshot(), {
      '/inventory': () =>
        new Promise<Response>((resolve) => {
          reply = resolve;
        }),
    });
    render(<TechStackView />);
    await settle();
    fireEvent.click(screen.getAllByRole('button', { name: /refresh/i })[0]!);
    await send('started', { jobId: 'j1', kind: 'inventory' });
    await send('failed', { jobId: 'j1', error: 'boom' });
    await act(async () => reply(json({ jobId: 'j1' }, 202)));
    await settle();
    expect(store().activeJob).toMatchObject({ id: 'j1', status: 'failed', error: 'boom' });
    expect(screen.getByRole('alert').textContent).toContain('boom');
    expect(cancelButton()).toBeNull();
  });

  it('keeps progress but takes the options of a repeated start', () => {
    store().jobStarted('j1', 'analyze');
    store().jobProgress('j1', { phase: 'enriching', completed: 1, total: 4 });
    store().jobStarted('j1', 'analyze', { depth: 'enrich' });
    expect(store().activeJob).toMatchObject({
      status: 'enriching',
      depth: 'enrich',
      progress: { completed: 1 },
    });
  });

  it.each(['j1', 'a-later-job'])(
    'shows the result of %s when a cancel finds the job completed',
    async (jobId) => {
      let saved = snapshot();
      serve(() => saved, { '/cancel': () => json({ jobId: 'j1', status: 'completed' }) });
      render(<TechStackView />);
      await settle();
      await send('started', { jobId: 'j1', kind: 'inventory' });
      saved = snapshot({ id: 's2', jobId });
      fireEvent.click(cancelButton()!);
      await settle();
      expect(store().snapshot?.id).toBe('s2');
      expect(store().activeJob?.status).toBe('completed');
    },
  );

  it.each(['failed', 'cancelled'] as const)(
    'reports a job found %s by a cancel',
    async (status) => {
      serve(() => snapshot(), { '/cancel': () => json({ jobId: 'j1', status }) });
      render(<TechStackView />);
      await settle();
      await send('started', { jobId: 'j1', kind: 'inventory' });
      fireEvent.click(cancelButton()!);
      await settle();
      expect(store().activeJob?.status).toBe(status);
      expect(cancelButton()).toBeNull();
    },
  );
});

describe('TechStack findings', () => {
  const finding = (id: string, severity: TechStackFinding['severity']): TechStackFinding => ({
    id,
    dependencyId: 'd1',
    type: 'upgrade',
    severity,
    action: 'none',
    confidence: 1,
    rationale: `why ${id}`,
    evidence: [],
  });

  it('lists the most severe first and counts every finding of a severity', () => {
    const low = Array.from({ length: 25 }, (_, i) => finding(`low-${i}`, 'low'));
    const { container } = render(
      <FindingsPanel
        findings={[...low, finding('worst', 'critical')]}
        dependenciesById={new Map()}
        onSelectDependency={() => {}}
      />,
    );
    const sections = [...container.querySelectorAll('section')];
    expect(sections[0]?.textContent).toContain('why worst');
    expect(sections[1]?.querySelector('.font-mono')?.textContent).toBe('25');
  });

  it.each([20, 21])('shows each of %i findings once across the pages', (total) => {
    const all = Array.from({ length: total }, (_, i) => finding(`<${i}>`, i % 2 ? 'low' : 'high'));
    const { container } = render(
      <FindingsPanel findings={all} dependenciesById={new Map()} onSelectDependency={() => {}} />,
    );
    const shown = () => container.textContent?.match(/<\d+>/g) ?? [];
    const first = shown();
    expect(first).toHaveLength(20);
    const next = screen.queryByRole('button', { name: /next/i });
    if (total > 20) fireEvent.click(next!);
    const seen = new Set([...first, ...shown()]);
    expect(seen.size).toBe(total);
  });
});

describe('TechStack SBOM export', () => {
  it.each(['spdx', 'cyclonedx'] as const)('saves the %s document of the engine', async (format) => {
    const document = `{"from":"engine ${format}"}`;
    const fetchMock = vi.fn(async () => new Response(document));
    vi.stubGlobal('fetch', fetchMock);
    let saved: Blob | undefined;
    vi.stubGlobal(
      'URL',
      Object.assign(URL, {
        createObjectURL: (blob: Blob) => {
          saved = blob;
          return 'blob:x';
        },
        revokeObjectURL: () => {},
      }),
    );
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await downloadReport(snapshot({ id: 'a/b' }), format);
    expect(fetchMock).toHaveBeenCalledWith(`/api/techstack/reports/a%2Fb?format=${format}`);
    const text = await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.readAsText(saved!);
    });
    expect(text).toBe(document);
  });

  it('rejects instead of saving an error answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: 'Report not found' }, 404)),
    );
    await expect(downloadReport(snapshot(), 'spdx')).rejects.toThrow('Report not found');
  });
});
