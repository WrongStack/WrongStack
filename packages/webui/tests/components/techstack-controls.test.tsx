import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TechStackView } from '../../src/components/TechStackView';
import { AnalyzeControls } from '../../src/components/TechStackView/AnalyzeControls';
import type { TechStackDependency, TechStackFinding } from '../../src/stores/techstack-store';
import { useTechStackStore } from '../../src/stores/techstack-store';

const store = () => useTechStackStore.getState();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
const dependency = (id: string): TechStackDependency => ({
  id,
  workspaceId: 'w',
  ecosystem: 'npm',
  name: `pkg-${id}`,
  direct: true,
  sourceType: 'registry',
  scope: 'runtime',
  status: 'current',
  requested: '^1.0.0',
  locked: '1.0.0',
  evidence: [],
});
const finding = (id: string, dependencyId: string): TechStackFinding => ({
  id,
  dependencyId,
  type: 'upgrade',
  severity: 'low',
  action: 'none',
  confidence: 0.5,
  rationale: `why ${id}`,
  evidence: [],
});
const snapshot = (id: string, names: string[], findings: TechStackFinding[] = []) => ({
  id,
  jobId: `job-${id}`,
  projectId: 'p',
  targetRoot: '/r',
  fingerprint: 'f',
  createdAt: '2026-12-01T10:00:00Z',
  workspaces: [],
  dependencies: names.map(dependency),
  findings,
  coverage: 'full' as const,
  adapterVersion: '1',
});
let saved: ReturnType<typeof snapshot>;
let routes: Record<string, () => Response | Promise<Response>>;
const press = async (name: RegExp) => {
  fireEvent.click(screen.getByRole('button', { name }));
  await settle();
};
/** The virtual list renders no rows in jsdom; the findings tab opens a package too. */
const open = async (id: string) => {
  await press(/^findings/i);
  await press(new RegExp(`^pkg-${id}$`));
};

beforeEach(() => {
  store().clear();
  saved = snapshot('s1', ['a']);
  routes = {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url.endsWith('/snapshot')) return json({ snapshot: saved, stale: false });
      const route = Object.keys(routes).find((part) => url.includes(part));
      return route ? routes[route]!() : json({ available: false, model: null, candidates: [] });
    }),
  );
});
afterEach(() => {
  cleanup();
  store().clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('needs a model only for the full analysis', async () => {
  const onAnalyze = vi.fn();
  render(<AnalyzeControls busy={false} onAnalyze={onAnalyze} onInventory={() => {}} />);
  await settle();
  const run = () =>
    screen
      .getAllByRole<HTMLButtonElement>('button')
      .filter((button) => /analy/i.test(button.textContent ?? ''))
      .at(-1)!;
  expect(run().disabled).toBe(true);
  expect(document.body.textContent).toMatch(/AI-assisted analyzes/i);
  act(() => store().setSelectedDepth('enrich'));
  expect(document.body.textContent).not.toMatch(/AI-assisted analyzes/i);
  fireEvent.click(run());
  expect(onAnalyze).toHaveBeenCalledOnce();
});

it('starts a changed list on its first page', async () => {
  const names = Array.from({ length: 200 }, (_, i) => String(i).padStart(3, '0'));
  saved = snapshot('s1', names);
  const { container } = render(<TechStackView />);
  await settle();
  const range = () => /\d+–\d+/.exec(container.textContent ?? '')?.[0];
  for (let i = 0; i < 4; i++) await press(/next/i);
  expect(range()).toBe('121–150');
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'pkg-1' } });
  await settle();
  expect(range()).toBe('1–30');
});

it('keeps each deep dive with its package', async () => {
  saved = snapshot('s1', ['a', 'b'], [finding('known', 'a'), finding('other', 'b')]);
  routes['/deps/a/'] = () => json({ findings: [finding('known', 'a'), finding('new', 'a')] });
  routes['/deps/b/'] = () => json({ error: 'no answer' }, 500);
  const { container } = render(<TechStackView />);
  await settle();
  const count = (text: string) => (container.textContent ?? '').split(text).length - 1;
  await open('a');
  await press(/deep dive/i);
  expect([count('why known'), count('why new')]).toEqual([1, 1]);
  await open('b');
  expect(count('why new')).toBe(0);
  await press(/deep dive/i);
  expect(count('no answer')).toBe(1);
  await open('a');
  expect([count('why new'), count('no answer')]).toEqual([1, 0]);
});

it('drops a deep dive that ends after a new snapshot arrived', async () => {
  saved = snapshot('s1', ['a'], [finding('known', 'a')]);
  let answer!: (response: Response) => void;
  routes['/deps/a/'] = () => new Promise((resolve) => (answer = resolve));
  const { container } = render(<TechStackView />);
  await settle();
  await open('a');
  await press(/deep dive/i);
  act(() => store().setSnapshot(snapshot('s2', ['a'], [finding('known', 'a')])));
  await act(async () => answer(json({ findings: [finding('late', 'a')] })));
  await settle();
  expect(container.textContent).not.toContain('why late');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: /deep dive/i }).disabled).toBe(
    false,
  );
});

it.each([
  ['failed', 'registry down'],
  ['cancelled', null],
  ['completed', null],
])('learns that a job %s when the socket did not say so', async (status, error) => {
  vi.useFakeTimers();
  render(<TechStackView />);
  await settle();
  act(() => store().jobStarted('j1', 'analyze'));
  routes['/jobs/j1'] = () => json({ error: 'Job not found' }, 404);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  expect(store().activeJob?.status).toBe('queued');
  routes['/jobs/j1'] = () => json({ job: { id: 'j1', status, ...(error ? { error } : {}) } });
  saved = snapshot('s2', ['a']);
  await act(() => vi.advanceTimersByTimeAsync(10_000));
  await settle();
  expect(store().activeJob?.status).toBe(status);
  expect(store().error).toBe(error);
  expect(store().snapshot?.id).toBe(status === 'completed' ? 's2' : 's1');
  const calls = vi.mocked(fetch).mock.calls.length;
  await act(() => vi.advanceTimersByTimeAsync(60_000));
  expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
});
