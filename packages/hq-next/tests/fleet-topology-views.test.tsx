// @vitest-environment jsdom

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { type Edge, type Node, NodeChangeset, type ReactFlowProps } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FleetView } from '../src/features/fleet/fleet-view';
import { MobileProjectsView } from '../src/features/projects/mobile-projects-view';
import { resetHqLocalPrefs, setHqFleetPrefs } from '../src/hq/data/local-prefs';
import { useHqStore } from '../src/hq/data/store';
import type { FleetTopologyNode } from '../src/hq/domain/fleet-topology-types';
import { SurfaceProvider } from '../src/lib/surface';
import { liveSnapshot, snapshot, snapshotWithClient, T0 } from './hq/fixtures/hq';

const navigation = vi.hoisted(() => ({
  pathname: '/fleet/',
  params: new URLSearchParams(),
  router: { push: vi.fn(), replace: vi.fn() },
}));

vi.mock('next/navigation', () => ({
  useRouter: () => navigation.router,
  usePathname: () => navigation.pathname,
  useSearchParams: () => navigation.params,
}));

type TestNode = Node<FleetTopologyNode, 'fleet'>;
type FlowProps = ReactFlowProps<TestNode, Edge>;
let flowProps: FlowProps | undefined;
const fitView = vi.hoisted(() => vi.fn());

// JSDOM has no graph geometry. Drive the canvas callbacks while keeping
// React Flow's node state and HQ's actual card and layout logic.
vi.mock('@xyflow/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@xyflow/react')>();
  return {
    ...actual,
    ReactFlow: (props: FlowProps) => {
      flowProps = props;
      const Card = props.nodeTypes?.fleet;
      return (
        <div>
          {props.nodes?.map((node) => (
            <div key={node.id}>
              <button
                type="button"
                aria-label={`Select graph node ${node.data.label}`}
                onClick={(event) => props.onNodeClick?.(event, node)}
              >
                Select
              </button>
              {Card !== undefined && (
                <Card
                  id={node.id}
                  type="fleet"
                  data={node.data}
                  selected={node.selected === true}
                  dragging={false}
                  draggable
                  deletable
                  selectable
                  zIndex={0}
                  positionAbsoluteX={node.position.x}
                  positionAbsoluteY={node.position.y}
                  isConnectable={false}
                />
              )}
            </div>
          ))}
        </div>
      );
    },
    useReactFlow: () => ({ fitView }),
    Background: () => null,
    Controls: () => null,
    Handle: () => null,
    MiniMap: () => null,
  };
});

function graph(): FlowProps {
  if (flowProps === undefined) throw new Error('Expected the graph to be rendered');
  return flowProps;
}

function graphAgent(): TestNode {
  const agent = graph().nodes?.find((node) => node.data.agentId === 'reviewer');
  if (agent === undefined) throw new Error('Expected the reviewer graph node');
  return agent;
}

const fetchHq = vi.fn<(path: string) => Promise<Response>>();

function fleetSnapshot(currentTool = 'Read release notes') {
  const live = liveSnapshot('session-1', ['reviewer', 'idle']);
  const session = live.liveSessions![0]!;
  const client = snapshotWithClient('client-1').clients[0]!;
  return {
    ...live,
    clients: [{ ...client, hostname: 'desk', version: '1.0.0' }],
    projects: [
      {
        projectId: 'project-1',
        projectName: 'Delivery',
        projectRootDisplay: '/tmp/project',
        machineIds: ['machine-1'],
        activeClients: 1,
        activeSessions: 1,
        activeSubagents: 1,
        totalCostUsd: 1.25,
        lastActivityAt: T0,
        status: 'active' as const,
      },
    ],
    liveSessions: [
      {
        ...session,
        projectName: 'Delivery',
        hostname: 'desk',
        clientId: client.clientId,
        gitBranch: 'main',
        agents: session.agents.map((agent) =>
          agent.id === 'reviewer' ? { ...agent, status: 'running' as const, currentTool } : agent,
        ),
      },
    ],
  };
}

beforeEach(() => {
  navigation.pathname = '/fleet/';
  navigation.params = new URLSearchParams();
  vi.clearAllMocks();
  flowProps = undefined;
  useHqStore.setState(useHqStore.getInitialState(), true);
  resetHqLocalPrefs();
  setHqFleetPrefs({ layout: 'compact' });
  fetchHq.mockReset();
  vi.stubGlobal('fetch', fetchHq);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Fleet', () => {
  beforeEach(() => {
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/sessions/session-1/agents/reviewer/messages?full=1') {
        return Response.json({ subagentId: 'reviewer', total: 0, entries: [] });
      }
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('distinguishes initial loading from an empty fleet and filters idle nodes in both views', () => {
    render(<FleetView />);
    expect(screen.getByText('Waiting for fleet data…')).toBeVisible();
    act(() => useHqStore.setState({ snapshot: snapshot() }));
    expect(screen.getByRole('heading', { name: 'No machine is reporting yet' })).toBeVisible();
    act(() => useHqStore.setState({ snapshot: fleetSnapshot() }));

    expect(screen.getByRole('button', { name: /agent-idle/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Hide idle' }));
    expect(screen.getByRole('button', { name: 'Hide idle (1)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByRole('button', { name: /agent-idle/ })).toBeNull();
    expect(screen.getByRole('button', { name: /agent-reviewer/ })).toBeVisible();

    const search = screen.getByRole('searchbox', { name: 'Search the fleet' });
    fireEvent.change(search, { target: { value: 'absent-agent' } });
    expect(screen.getByText('Nothing in the fleet matches this search.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Graph' }));
    expect(screen.getByRole('button', { name: 'Graph' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Select graph node agent-reviewer' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Select graph node agent-idle' })).toBeNull();
  });

  it('leaves focus inside an open preview during a live snapshot and returns it on Escape', async () => {
    useHqStore.setState({ snapshot: fleetSnapshot() });
    render(<FleetView />);
    const row = screen.getByRole('button', { name: /agent-reviewer/ });
    row.focus();
    fireEvent.click(row);
    const preview = within(screen.getByRole('dialog', { name: 'agent-reviewer' }));
    expect(await preview.findByText('Nothing has been said here yet.')).toBeVisible();
    const openConsole = preview.getByRole('button', { name: 'Open in Console' });
    openConsole.focus();
    expect(openConsole).toHaveFocus();

    act(() => useHqStore.setState({ snapshot: fleetSnapshot('Review the draft') }));

    expect(openConsole).toHaveFocus();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(row).toHaveFocus();
  });

  it('keeps dragged positions during live updates and restores layout on Auto arrange', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    setHqFleetPrefs({ layout: 'map' });
    useHqStore.setState({ snapshot: fleetSnapshot() });
    await act(async () => {
      render(<FleetView />);
    });
    const reviewer = graphAgent();
    expect(screen.getByText('Read release notes')).toBeVisible();
    expect(graph().edges?.find((edge) => edge.target === reviewer.id)?.animated).toBe(true);

    const position = { x: 900, y: 440 };
    act(() => {
      graph().onNodesChange?.(
        new NodeChangeset<TestNode>([
          { type: 'position', id: reviewer.id, position, dragging: false },
        ]),
      );
      graph().onNodeDragStop?.(new MouseEvent('mouseup'), reviewer, [reviewer]);
    });
    expect(graphAgent().position).toEqual(position);
    act(() => useHqStore.setState({ snapshot: fleetSnapshot('Review the draft') }));
    expect(graphAgent().position).toEqual(position);
    expect(screen.getByText('Review the draft')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Auto arrange' }));
    expect(graphAgent().position).toEqual(reviewer.position);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    expect(fitView).toHaveBeenCalledWith({ padding: '6.5%', minZoom: 0.8, duration: 400 });
    fireEvent.click(screen.getByRole('button', { name: 'Select graph node desk' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Select graph node agent-reviewer' }));
    });
    const preview = within(screen.getByRole('dialog', { name: 'agent-reviewer' }));
    fireEvent.click(preview.getByRole('button', { name: 'Open in Console' }));
    expect(navigation.router.push).toHaveBeenLastCalledWith(
      '/fleet/console/?session=session-1&agent=reviewer',
    );
    expect(useHqStore.getState()).toMatchObject({
      selectedSessionId: 'session-1',
      selectedAgentId: 'reviewer',
    });
  });
});

function MobileProjects() {
  return (
    <SurfaceProvider surface="mobile">
      <MobileProjectsView />
    </SurfaceProvider>
  );
}

describe('Mobile Projects', () => {
  beforeEach(() => {
    navigation.pathname = '/mobile/fleet/projects/';
    fetchHq.mockImplementation(async (path) => {
      if (path === '/api/alerts') return Response.json({ active: [] });
      if (path.startsWith('/api/events?type=')) return Response.json({ events: [] });
      throw new Error(`Unexpected HQ request ${path}`);
    });
  });

  it('expands one project through the URL and sends its machine, chat and board links to mobile routes', async () => {
    const snapshot = fleetSnapshot();
    const session = snapshot.liveSessions[0]!;
    useHqStore.setState({
      snapshot: {
        ...snapshot,
        liveSessions: [
          {
            ...session,
            agents: session.agents.map((agent) =>
              agent.id === 'reviewer' ? { ...agent, status: 'error' } : agent,
            ),
          },
        ],
      },
    });
    navigation.params = new URLSearchParams('filter=active');
    const view = render(<MobileProjects />);
    expect(
      await screen.findByRole('heading', { name: '1 of 1 project with a session open' }),
    ).toBeVisible();
    expect(screen.getByText('0 agents working · 1 waiting on you')).toBeVisible();
    const row = screen.getByRole('button', { name: /^Delivery/ });
    expect(row).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(row);
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/mobile/fleet/projects/?filter=active&project=project-1',
      { scroll: false },
    );
    navigation.params = new URLSearchParams('filter=active&project=project-1');
    view.rerender(<MobileProjects />);
    expect(row).toHaveAttribute('aria-expanded', 'true');
    expect(
      screen
        .getByRole('link', { name: 'agent-reviewer stopped with an error' })
        .getAttribute('href'),
    ).toMatch(/^\/mobile\/chat\/?$/);
    expect(screen.getByRole('link', { name: 'desk, online' }).getAttribute('href')).toMatch(
      /^\/mobile\/fleet\/?\?machine=host%3Adesk$/,
    );
    expect(screen.getByRole('link', { name: /desk.*CLI.*main/ }).getAttribute('href')).toMatch(
      /^\/mobile\/chat\/?\?session=session-1$/,
    );
    expect(screen.getByRole('link', { name: 'Open its board' }).getAttribute('href')).toMatch(
      /^\/mobile\/board\/?\?project=project-1$/,
    );
    fireEvent.click(row);
    expect(navigation.router.replace).toHaveBeenLastCalledWith(
      '/mobile/fleet/projects/?filter=active',
      { scroll: false },
    );
  });

  it('shows a remembered project and its offline machine without offering live actions', async () => {
    await act(async () => {
      render(<MobileProjects />);
    });
    expect(screen.getByText('Waiting for fleet data…')).toBeVisible();
    act(() => useHqStore.setState({ snapshot: snapshot() }));
    expect(screen.getByRole('heading', { name: 'No project has reported yet' })).toBeVisible();

    navigation.params = new URLSearchParams('project=archive');
    act(() =>
      useHqStore.setState({
        snapshot: {
          ...snapshot(),
          offlineMachines: [
            {
              key: 'host:retired',
              hostname: 'retired',
              machineIds: ['machine-retired'],
              projects: [{ projectId: 'archive', projectName: 'Archive' }],
              firstSeenAt: T0,
              lastSeenAt: T0,
            },
          ],
        },
      }),
    );

    expect(screen.getByRole('button', { name: /^Archive/ })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText(/No client of this project is connected/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'retired, offline' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Open its board' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Open sessions' })).toBeNull();
  });
});
