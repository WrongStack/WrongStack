// @vitest-environment jsdom
import type { Edge, Node } from '@xyflow/react';
import { act, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  activityMatchesNode,
  indexActivitiesByNode,
  packageResolver,
} from '../src/atlas/CodeMapActivityHelpers.js';
import type { CodeMapNodeData } from '../src/atlas/CodeMapVisuals.js';
import { type FileActivity, useCodemapActivityStore } from '../src/atlas/codemap-activity-store.js';
import {
  type CodeMapGraphResponse,
  collapseGraphClusters,
  type GraphNodeData,
  layoutGraph,
  listGraphClusters,
} from '../src/atlas/codemap-model.js';
import { applyAtlasFrame } from '../src/atlas/frames.js';
import { useCodeMapActivity } from '../src/atlas/use-code-map-activity.js';
import { useCodeMapFlow } from '../src/atlas/use-code-map-flow.js';
import { useCodeMapGraphView } from '../src/atlas/use-code-map-graph-view.js';

const file = (name: string, extra: Partial<GraphNodeData> = {}): GraphNodeData => ({
  id: name,
  label: name,
  kind: 'file',
  file: `/r/${name}`,
  package: 'p',
  ...extra,
});
const edit = (name: string, timestamp: number): FileActivity => ({
  id: `${name}:${timestamp}`,
  toolUseId: `${name}:${timestamp}`,
  filePath: `/r/${name}`,
  type: 'edit',
  toolName: 'edit',
  summary: '',
  timestamp,
  agentId: 'x',
  sessionId: 's',
});
const none: FileActivity[] = [];
const noClusters: ReadonlySet<string> = new Set();
const ignore = () => undefined;
const fitView = (() => Promise.resolve(true)) as never;

interface Props {
  graph: CodeMapGraphResponse;
  selectedId?: string | null;
  collapsed?: ReadonlySet<string>;
  active?: FileActivity[];
  recent?: FileActivity[];
}
let nodes: Node[] = [];
let edges: Edge[] = [];
function Canvas({
  graph,
  selectedId = null,
  collapsed = noClusters,
  active = none,
  recent = none,
}: Props) {
  const [flowNodes, setFlowNodes] = useState<Node[]>([]);
  const [flowEdges, setFlowEdges] = useState<Edge[]>([]);
  nodes = flowNodes;
  edges = flowEdges;
  const view = useCodeMapGraphView({
    graph,
    edgeFilter: 'all',
    selectedId,
    canvasMode: 'smart',
    layout: 'subsystems',
    currentScopeKey: 'packages',
    collapsedClusters: collapsed,
  });
  useCodeMapFlow({
    ...view,
    selectedId,
    deferredActiveOperations: active,
    deferredPulseActivities: none,
    deferredRecentActivities: recent,
    handleSelectNode: ignore,
    handleOpenNode: ignore,
    setHistoryFile: ignore,
    setFlowNodes,
    setFlowEdges,
    setAgentTrailCount: ignore,
    lastFlowStructuralKey: useRef(''),
    flowRebuildTimer: useRef<number | null>(null),
    lastFitSignature: useRef(''),
    fitView,
    activityFlowKey: '',
  });
  return null;
}
let root: Root;
const show = (props: Props) => act(async () => root.render(<Canvas {...props} />));
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
const data = (id: string) =>
  nodes.find((node) => node.id === id)?.data as unknown as CodeMapNodeData;

beforeEach(() => {
  (globalThis as Record<string, unknown>)['IS_REACT_ACT_ENVIRONMENT'] = true;
  vi.useFakeTimers();
  useCodemapActivityStore.getState().clear();
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
});

it('redraws the newest telemetry on a cadence while updates keep arriving', async () => {
  const graph = { nodes: [file('a.ts'), file('b.ts')], edges: [] };
  await show({ graph });
  for (let i = 1; i <= 3; i++) {
    await show({ graph, active: [edit('b.ts', i)] });
    await wait(50);
  }
  expect(data('b.ts').isActive).toBe(true);
  await show({ graph, active: none });
  await wait(120);
  expect(data('b.ts').isActive).toBe(false);
});

it('highlights a selection at once', async () => {
  const graph = { nodes: [file('a.ts'), file('b.ts')], edges: [] };
  await show({ graph });
  await show({ graph, selectedId: 'a.ts' });
  expect(data('a.ts').selected).toBe(true);
});

it('gives every trail hop of one multi-file patch its own edge id', async () => {
  const names = ['a.ts', 'b.ts', 'c.ts', 'd.ts'];
  await show({
    graph: { nodes: names.map((name) => file(name)), edges: [] },
    recent: names.map((name) => edit(name, 7)),
  });
  const trail = edges.filter((edge) => edge.id.startsWith('trail:'));
  expect(trail).toHaveLength(3);
  expect(new Set(trail.map((edge) => edge.id)).size).toBe(3);
});

it('counts and lights the links of a collapsed cluster', async () => {
  const link = (source: string, target: string) => ({
    source,
    target,
    weight: 2,
    refType: 'import' as const,
  });
  const graph = {
    nodes: [
      file('a1', { subsystem: 'A' }),
      file('a2', { subsystem: 'A' }),
      file('b1', { subsystem: 'B' }),
      file('c1', { subsystem: 'C' }),
    ],
    edges: [link('b1', 'a1'), link('a1', 'c1')],
  };
  const collapsed = new Set(['A']);
  await show({ graph, collapsed, selectedId: 'cluster-container:A' });
  expect(data('cluster-container:A')).toMatchObject({ incoming: 1, outgoing: 1 });
  expect(data('c1').dimmed).toBe(false);
  await show({ graph, collapsed, selectedId: 'b1' });
  expect(data('cluster-container:A').dimmed).toBe(false);
  expect(data('c1').dimmed).toBe(true);
});

it('keeps the other inferred clusters apart when one is collapsed', () => {
  const ids = ['a1', 'a2', 'a3', 'b1', 'b2', 'b3', 'c1', 'c2', 'c3'];
  const link = (source: string, target: string, weight: number) => ({
    source,
    target,
    weight,
    refType: 'call' as const,
  });
  const graph = {
    nodes: ids.map((id) => file(id)),
    edges: [
      ...['a', 'b', 'c'].flatMap((k) => [
        link(`${k}1`, `${k}2`, 10),
        link(`${k}2`, `${k}3`, 10),
        link(`${k}3`, `${k}1`, 10),
      ]),
      link('a1', 'b1', 1),
      link('b1', 'c1', 1),
    ],
  };
  const clusters = listGraphClusters(graph);
  const first = clusters.find((cluster) => cluster.memberIds.includes('a1'))!.name;
  const collapsed = collapseGraphClusters(graph, new Set([first]));
  const row = new Map(layoutGraph(collapsed, 'subsystems').map((p) => [p.node.id, p.position.y]));
  expect(row.get('b1')).toBe(row.get('b2'));
  expect(row.get('b1')).not.toBe(row.get('c1'));
  expect(graph.nodes.every((node) => node.subsystem === undefined)).toBe(true);
});

it('names the package of a live file from the index, and guesses only when it is unknown', () => {
  const packageOf = packageResolver([
    { nodes: [file('apps/web/main.ts', { package: '@acme/web' })], edges: [] },
    { nodes: [file('apps/api/x.ts', { package: 'wrong', external: true })], edges: [] },
  ]);
  expect(packageOf('/r/apps/web/main.ts')).toBe('@acme/web');
  expect(packageOf('apps\\web\\main.ts')).toBe('@acme/web');
  expect(packageOf('/r/apps/api/x.ts')).toBe('app:api');
  const node: GraphNodeData = { id: 'w', label: '@acme/web', kind: 'package' };
  const activity = edit('apps/web/main.ts', 1);
  expect(activityMatchesNode(activity, node, packageOf)).toBe(true);
  expect(indexActivitiesByNode([node], [activity], packageOf).get('w')).toEqual([activity]);
});

it('applies the agent filter and the pause to the pulses', async () => {
  let hook!: ReturnType<typeof useCodeMapActivity>;
  const Probe = () => {
    hook = useCodeMapActivity();
    return null;
  };
  await act(async () => root.render(<Probe />));
  const touch = (agentId: string, name: string) =>
    act(async () =>
      applyAtlasFrame({
        type: 'tool.started',
        payload: {
          id: name,
          name: 'edit',
          sessionId: 's',
          agentId,
          agentName: agentId,
          input: {},
          fileTargets: [{ filePath: `/r/${name}`, operation: 'edit' }],
        },
      }),
    );
  const pulses = () => hook.deferredPulseActivities.map((activity) => activity.filePath).sort();
  await touch('alpha', 'a.ts');
  await touch('beta', 'b.ts');
  expect(pulses()).toEqual(['/r/a.ts', '/r/b.ts']);
  await act(async () => hook.setAgentFilter('s:alpha'));
  expect(pulses()).toEqual(['/r/a.ts']);
  await act(async () => hook.setPausedPulses(hook.pulseActivities));
  await touch('alpha', 'c.ts');
  expect(pulses()).toEqual(['/r/a.ts']);
  await act(async () => hook.setPausedPulses(null));
  expect(pulses()).toEqual(['/r/a.ts', '/r/c.ts']);
});
