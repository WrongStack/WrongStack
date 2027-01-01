// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { touchClientGraphCache } from '../src/atlas/CodeMapActivityHelpers.js';
import type { FileActivity } from '../src/atlas/codemap-activity-store.js';
import { useCodemapIndexStore } from '../src/atlas/codemap-index-store.js';
import type { CodeMapGraphResponse, CodeMapScope } from '../src/atlas/codemap-model.js';
import { useCodeMapGraphLoader } from '../src/atlas/use-code-map-graph-loader.js';
import { SurfaceHostProvider } from '../src/host.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const graph = (...ids: string[]) => ({
  nodes: ids.map((id) => ({ id, label: id, kind: 'file', file: id })),
  edges: [],
});
let held: Array<{ file: string; finish: (body: unknown, status?: number) => void }> = [];
let files: () => Response = () => json(graph('one'));
const host = {
  getClient: () => null,
  fetch: (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://atlas.local');
    const file = url.searchParams.get('file');
    if (!file) return Promise.resolve(url.searchParams.has('package') ? files() : json(graph()));
    return new Promise<Response>((resolve) => {
      held.push({ file, finish: (body, status) => resolve(json(body, status)) });
    });
  },
} as never;
const t = ((_key: string, options?: { defaultValue?: string }) =>
  options?.defaultValue ?? '') as never;
const packages: CodeMapScope = { level: 'packages' };
const pendingSelection = { current: null };
const ignore = (() => undefined) as never;
const resolveSymbol = vi.fn();
let hook!: ReturnType<typeof useCodeMapGraphLoader>;
function Harness({ operations }: { operations: FileActivity[] }) {
  hook = useCodeMapGraphLoader({
    scope: packages,
    currentScopeKey: 'packages',
    t,
    pendingSelection,
    setSelectedId: ignore,
    activeOperations: operations,
    resolveActivitySymbol: resolveSymbol as never,
  });
  return null;
}
const operation = (file: string): FileActivity => ({
  id: file,
  toolUseId: file,
  filePath: file,
  type: 'read',
  toolName: 'read',
  summary: 'read',
  timestamp: 1,
  status: 'active',
  line: 5,
});
let root: Root;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const show = async (operations: FileActivity[]) => {
  await act(async () => {
    root.render(
      <SurfaceHostProvider host={host}>
        <Harness operations={operations} />
      </SurfaceHostProvider>,
    );
  });
  await settle();
};
const finish = async (file: string, body: unknown, status?: number) => {
  const read = held.find((candidate) => candidate.file === file)!;
  held = held.filter((candidate) => candidate !== read);
  await act(async () => read.finish(body, status));
  await settle();
};

beforeEach(async () => {
  (globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true;
  held = [];
  files = () => json(graph('one'));
  resolveSymbol.mockClear();
  root = createRoot(document.createElement('div'));
});
afterEach(() => act(async () => root.unmount()));

it('keeps the package list and the opened packages when live lookups fill the cache', () => {
  const cache = new Map<string, CodeMapGraphResponse>();
  const entry = { nodes: [], edges: [] };
  for (const key of ['packages', 'files:a']) touchClientGraphCache(cache, key, entry, 4);
  for (let i = 0; i < 10; i++) touchClientGraphCache(cache, `symbols:${i}`, entry, 4);
  expect([...cache.keys()]).toEqual(['packages', 'files:a', 'symbols:8', 'symbols:9']);
  for (const key of ['b', 'c', 'd', 'e']) touchClientGraphCache(cache, `files:${key}`, entry, 4);
  expect([...cache.keys()]).toEqual(['packages', 'files:c', 'files:d', 'files:e']);
});

it('keeps an opened package through a failed refresh and asks for it again', async () => {
  const branch: CodeMapScope = { level: 'files', package: 'pkg-a' };
  const shown = () => hook.packageGraph('pkg-a')?.nodes.map((node) => node.id);
  await show([]);
  await act(() => hook.ensureBranch(branch));
  files = () => json({ error: 'CodeMap index refresh in progress', refreshing: true }, 503);
  await act(async () => useCodemapIndexStore.getState().notifyIndexUpdated());
  await settle();
  expect(shown()).toEqual(['one']);
  files = () => json(graph('two'));
  await act(() => hook.ensureBranch(branch));
  expect(shown()).toEqual(['two']);
});

it('keeps two symbol lookups in flight and moves on past files without an answer', async () => {
  const operations = ['f1', 'f2', 'f3', 'f4'].map(operation);
  await show(operations);
  await show([...operations]);
  expect(held.map((read) => read.file)).toEqual(['f1', 'f2']);
  await finish('f1', graph());
  expect(held.map((read) => read.file)).toEqual(['f2', 'f3']);
  await finish('f2', { error: 'down' }, 500);
  expect(held.map((read) => read.file)).toEqual(['f3', 'f4']);
  await finish('f3', {
    nodes: [{ id: 's3', label: 'three', kind: 'symbol', file: 'f3', line: 1 }],
    edges: [],
  });
  expect(resolveSymbol).toHaveBeenCalledWith('f3', 'f3', expect.objectContaining({ id: 's3' }));
  // Nothing is asked again until the operations change.
  expect(held.map((read) => read.file)).toEqual(['f4']);
  await finish('f4', graph());
  expect(held).toEqual([]);
});
