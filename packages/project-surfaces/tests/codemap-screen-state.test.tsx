// @vitest-environment jsdom
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CodeMap } from '../src/atlas/CodeMap.js';
import { LiveControlBar } from '../src/atlas/CodeMapLiveOverlay.js';
import { CodeMapRelationInspector } from '../src/atlas/CodeMapRelationInspector.js';
import { CodeMapSelectedNodeSummary } from '../src/atlas/CodeMapSelectedNodeSummary.js';
import { useCodemapActivityStore } from '../src/atlas/codemap-activity-store.js';
import type { CodeMapGraphResponse, GraphNodeData } from '../src/atlas/codemap-model.js';
import { applyAtlasFrame } from '../src/atlas/frames.js';
import { SurfaceHostProvider } from '../src/host.js';

const file = (name: string, pkg = 'pkg-a'): GraphNodeData => ({
  id: `file:/r/${name}`,
  label: name.split('/').at(-1)!,
  kind: 'file',
  file: `/r/${name}`,
  package: pkg,
});
const pkg = (name: string): GraphNodeData => ({
  id: `pkg:${name}`,
  label: name,
  kind: 'package',
  package: name,
  fileCount: 3,
  symbolCount: 90,
});
const graph = (...nodes: GraphNodeData[]): CodeMapGraphResponse => ({ nodes, edges: [] });
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
const ignore = () => undefined;
let urls: URL[] = [];
let answer: (url: URL) => Promise<Response> | Response = () => json(graph());
const host = {
  getClient: () => null,
  fetch: async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://atlas.local');
    urls.push(url);
    return answer(url);
  },
} as never;
let root: Root;
let box: HTMLDivElement;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const show = async (element: ReactElement) => {
  await act(async () =>
    root.render(<SurfaceHostProvider host={host}>{element}</SurfaceHostProvider>),
  );
  await settle();
};
const click = async (element: Element | null | undefined) => {
  await act(async () => (element as HTMLElement).click());
  await settle();
};
const pick = (select: HTMLSelectElement, value: string) =>
  act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

beforeEach(() => {
  (globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m22 = 1;
    },
  );
  useCodemapActivityStore.getState().clear();
  urls = [];
  box = document.createElement('div');
  document.body.append(box);
  root = createRoot(box);
});
afterEach(async () => {
  await act(async () => root.unmount());
  box.remove();
  vi.unstubAllGlobals();
});

it('selects the last file picked while its package is still loading', async () => {
  let finish: (response: Response) => void = ignore;
  let opened = 0;
  answer = (url) => {
    if (!url.searchParams.has('package')) return json(graph(pkg('pkg-a')));
    opened += 1;
    return opened === 1
      ? json(graph(file('src/one.ts'), file('src/two.ts')))
      : new Promise((resolve) => {
          finish = resolve;
        });
  };
  const sidebar = () => [...box.querySelectorAll<HTMLElement>('aside.ws-code-sidebar button')];
  const named = (name: string) =>
    sidebar().find((button) => button.querySelector('span.font-mono')?.textContent === name);
  await show(<CodeMap />);
  await click(box.querySelector('aside.ws-code-sidebar button[aria-label]'));
  const { useCodemapIndexStore } = await import('../src/atlas/codemap-index-store.js');
  await act(async () => useCodemapIndexStore.getState().notifyIndexUpdated());
  await settle();
  await click(named('one.ts'));
  await click(named('two.ts'));
  await act(async () => finish(json(graph(file('src/one.ts'), file('src/two.ts')))));
  await settle();
  expect(
    box.querySelector('aside.ws-code-inspector .font-mono.text-sm.font-semibold')?.textContent,
  ).toBe('two.ts');
});

it('opens the indexed package of a live file', async () => {
  const filePath = '/r/apps/desktop-v2/src/Atlas.tsx';
  const label = '@wrongstack/desktop-v2';
  answer = (url) => {
    if (url.searchParams.has('file'))
      return json(
        graph({ id: 'sym:1', label: 'zed', kind: 'symbol', file: filePath, package: label }),
      );
    return json(url.searchParams.has('package') ? graph() : graph(pkg(label)));
  };
  await show(<CodeMap />);
  await act(async () =>
    applyAtlasFrame({
      type: 'tool.started',
      payload: {
        id: 'r1',
        name: 'read',
        sessionId: 's',
        agentId: 'a',
        input: {},
        fileTargets: [{ filePath, operation: 'read' }],
      },
    }),
  );
  await settle();
  await click(box.querySelector('section.pointer-events-auto button'));
  expect(urls.map((url) => url.searchParams.get('package')).filter(Boolean)).toEqual([label]);
});

it('keeps showing the agent filter that is applied', async () => {
  await show(
    <LiveControlBar
      paused={false}
      followLive={false}
      agentFilter="s1:alpha"
      agents={[]}
      onTogglePaused={ignore}
      onToggleFollow={ignore}
      onAgentFilter={ignore}
    />,
  );
  const select = box.querySelector('select')!;
  expect(select.value).toBe('s1:alpha');
  expect(select.options).toHaveLength(2);
});

it('shows the file count of a package and the symbol count of a file', async () => {
  const metrics = async (node: GraphNodeData) => {
    await show(
      <CodeMapSelectedNodeSummary
        node={node}
        incomingCount={0}
        outgoingCount={0}
        onOpenNode={ignore}
        onOpenActivity={ignore}
      />,
    );
    const label = [...box.querySelectorAll('div')].find(
      (element) =>
        element.children.length === 0 &&
        ['files', 'symbols', 'line'].includes(element.textContent ?? ''),
    );
    return `${label?.previousElementSibling?.textContent} ${label?.textContent}`;
  };
  expect(await metrics(pkg('pkg-a'))).toBe('3 files');
  expect(await metrics({ ...file('a.ts'), symbolCount: 120 })).toBe('120 symbols');
  expect(await metrics({ ...file('a.ts'), kind: 'symbol', line: 7 })).toBe('7 line');
});

it('drops a path target that the opened scope does not have', async () => {
  const onHighlightPath = vi.fn();
  const inspector = (shown: CodeMapGraphResponse) => (
    <CodeMapRelationInspector
      selectedNode={shown.nodes[0]}
      incoming={[]}
      outgoing={[]}
      filteredGraph={shown}
      expandedRelations={new Set()}
      activeOperations={[]}
      recentActivities={[]}
      activityTotalCount={0}
      selectedActivities={[]}
      onClearSelection={ignore}
      onOpenNode={ignore}
      onOpenActivity={ignore}
      onLocateActivity={ignore}
      onToggleRelation={ignore}
      onSelectNode={ignore}
      onHighlightPath={onHighlightPath}
    />
  );
  const message = () => box.querySelector('select')!.nextElementSibling;
  const first = graph(file('a.ts'), file('b.ts'));
  await show(inspector(first));
  await pick(box.querySelector('select')!, first.nodes[1]!.id);
  expect(message()).not.toBeNull();
  await show(inspector(graph(file('x.ts'), file('y.ts'))));
  expect(box.querySelector('select')!.value).toBe('');
  expect(message()).toBeNull();
});
