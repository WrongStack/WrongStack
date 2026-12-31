// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { useCodemapIndexStore } from '../src/atlas/codemap-index-store.js';
import { type CodeMapScope, scopeKey } from '../src/atlas/codemap-model.js';
import { useCodeMapGraphLoader } from '../src/atlas/use-code-map-graph-loader.js';
import { SurfaceHostProvider } from '../src/host.js';

const answer = (id: string) =>
  new Response(JSON.stringify({ nodes: [{ id, label: id, kind: 'file' }], edges: [] }), {
    status: 200,
  });
let reads: Array<{ pkg: string; finish: (id: string) => void }> = [];
const host = {
  getClient: () => null,
  fetch: (input: RequestInfo | URL) => {
    const pkg = new URL(String(input), 'http://atlas.local').searchParams.get('package');
    if (!pkg) return Promise.resolve(answer('root'));
    return new Promise<Response>((resolve) => {
      reads.push({ pkg, finish: (id) => resolve(answer(id)) });
    });
  },
} as never;
const t = ((_key: string, options?: { defaultValue?: string }) =>
  options?.defaultValue ?? '') as never;
const noOperations: never[] = [];
const packages: CodeMapScope = { level: 'packages' };
const pkgA: CodeMapScope = { level: 'files', package: 'pkg-a' };
const pendingSelection = { current: null as string | null };
let selected: string | null = null;
const setSelectedId: React.Dispatch<React.SetStateAction<string | null>> = (next) => {
  selected = typeof next === 'function' ? next(selected) : next;
};
const resolveActivitySymbol = () => undefined;
let hook!: ReturnType<typeof useCodeMapGraphLoader>;
function Harness({ scope }: { scope: CodeMapScope }) {
  hook = useCodeMapGraphLoader({
    scope,
    currentScopeKey: scopeKey(scope),
    t,
    pendingSelection,
    setSelectedId,
    activeOperations: noOperations,
    resolveActivitySymbol,
  });
  return null;
}
let root: Root;
const show = (scope: CodeMapScope) =>
  act(async () => {
    root.render(
      <SurfaceHostProvider host={host}>
        <Harness scope={scope} />
      </SurfaceHostProvider>,
    );
  });
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const finish = async (read: (typeof reads)[number] | undefined, id: string) => {
  await act(async () => read!.finish(id));
  await settle();
};
const indexUpdated = () => act(async () => useCodemapIndexStore.getState().notifyIndexUpdated());
const shown = () => hook.graph.nodes[0]?.id;

beforeEach(async () => {
  (globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true;
  reads = [];
  selected = null;
  pendingSelection.current = null;
  root = createRoot(document.createElement('div'));
  await show(packages);
  await settle();
  expect(shown()).toBe('root');
});
afterEach(() => act(async () => root.unmount()));

it('finishes a navigation during index updates, keeps its selection, then refreshes once', async () => {
  pendingSelection.current = 'n1';
  await show(pkgA);
  await indexUpdated();
  await indexUpdated();
  expect(reads).toHaveLength(1);
  await finish(reads.at(-1), 'n1');
  expect(shown()).toBe('n1');
  expect(selected).toBe('n1');
  expect(pendingSelection.current).toBeNull();
  expect(reads).toHaveLength(2);
  expect(hook.loading).toBe(false);
  await finish(reads.at(-1), 'n1');
  expect(selected).toBe('n1');
  expect(reads).toHaveLength(2);
});

it('applies the requested selection when the navigation and an index update land together', async () => {
  pendingSelection.current = 'n1';
  await act(async () => {
    useCodemapIndexStore.getState().notifyIndexUpdated();
    root.render(
      <SurfaceHostProvider host={host}>
        <Harness scope={pkgA} />
      </SurfaceHostProvider>,
    );
  });
  await finish(reads.at(-1), 'n1');
  expect(selected).toBe('n1');
});

it('still refreshes the map on screen in the background', async () => {
  await show(pkgA);
  await finish(reads.at(-1), 'n1');
  selected = 'n1';
  await indexUpdated();
  expect(hook.loading).toBe(false);
  expect(shown()).toBe('n1');
  await finish(reads.at(-1), 'n2');
  expect(shown()).toBe('n2');
  expect(selected).toBeNull();
});

it('asks again for a branch whose answer predates an index update', async () => {
  const branch: CodeMapScope = { level: 'files', package: 'pkg-b' };
  const open = () =>
    act(async () => {
      void hook.ensureBranch(branch);
    });
  await open();
  await indexUpdated();
  await finish(reads[0], 'old');
  expect(hook.packageGraph('pkg-b')?.nodes[0]?.id).toBe('old');
  await open();
  expect(reads).toHaveLength(2);
  await finish(reads[1], 'new');
  await open();
  expect(reads).toHaveLength(2);
});
