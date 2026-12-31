import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';
import { AgentsMonitor } from '../src/components/agents-monitor.js';
import { CoordinatorPanel } from '../src/components/coordinator-panel.js';
import { FleetMonitor } from '../src/components/fleet-monitor.js';
import { GoalPanel } from '../src/components/goal-panel.js';
import { KanbanPanel } from '../src/components/kanban-panel.js';
import {
  MonitorShell,
  MonitorViewportProvider,
  PanelInputProvider,
} from '../src/components/monitor-shell.js';
import { PlanPanel } from '../src/components/plan-panel.js';
import { ProcessListMonitor } from '../src/components/process-list.js';
import { ProjectPicker } from '../src/components/project-picker.js';
import { QueuePanel } from '../src/components/queue-panel.js';
import { SessionsPanel } from '../src/components/sessions-panel.js';
import { TodosMonitor } from '../src/components/todos-monitor.js';
import { WorktreeMonitor } from '../src/components/worktree-monitor.js';
import { Text } from '../src/ink.js';
import { displayWidth } from '../src/terminal-width.js';
import { createTestState } from './helpers/create-test-state.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

vi.mock('@wrongstack/kanban', async (original) => ({
  ...(await original<typeof import('@wrongstack/kanban')>()),
  listBoards: vi.fn(async () => []),
}));
const noop = () => {};

it.each([
  [32, 8],
  [40, 12],
  [80, 18],
])('prioritizes failed and live work on F11 at %ix%i', async (columns, rows) => {
  const coordinator = createTestState().coordinator;
  coordinator.healthy = true;
  coordinator.goals = [
    {
      id: 'one',
      title: 'Review all the narrow panels',
      status: 'active',
      participants: [],
      tasks: [
        ...Array.from({ length: 6 }, (_, i) => ({
          id: String(i),
          title: 'Done ' + i,
          status: 'done' as const,
        })),
        { id: 'verify', title: 'Verify', status: 'running', assignedTo: 'worker' },
        { id: 'compile', title: 'Build', status: 'failed', assignedTo: 'agent' },
      ],
    },
  ];
  coordinator.timeline = [
    { kind: 'deadlock', icon: '!', at: 9000, text: 'Worker waiting for build' },
  ];
  const view = renderRealTty(
    <MonitorViewportProvider value={{ columns, rows, functionKey: 11 }}>
      <CoordinatorPanel coordinator={coordinator} nowTick={10000} onClose={noop} />
    </MonitorViewportProvider>,
    { columns, rows },
  );
  try {
    await settle();
    const frame = view.lastFrame();
    expect(frame).toMatch(/failed +Build +agent/);
    expect(frame).toMatch(/running +Verify +worker/);
    expect(frame).toContain('PgUp/Dn');
    expect(frame).toContain('Esc');
    expect(frame).not.toContain('Alt+PgUp');
    expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
    if (rows >= 12) expect(frame).toContain('Deadlock');
    view.stdin.write('\x1b[6~');
    await settle();
    expect(view.lastFrame()).toContain('Done');
    expect(view.lastFrame()).not.toContain('Verify');
    view.stdin.write('\x1b[5~');
    await settle();
    expect(view.lastFrame()).toContain('Verify');
  } finally {
    view.unmount();
  }
});

describe('F6 and F9 checklists', () => {
  const tasks = ['Desktop', 'Terminal', 'Mobile', 'Web'].map((name, i) => ({
    id: String(i),
    content: 'Review the selected project layout for ' + name,
    status: 'pending' as const,
  }));
  it('keeps focus on a task as its status moves it to the front', async () => {
    const panel = (running: boolean) => (
      <MonitorViewportProvider value={{ columns: 40, rows: 12, functionKey: 6 }}>
        <TodosMonitor
          todos={tasks.map((task, i) =>
            running && i === 1
              ? { ...task, status: 'in_progress' as const, activeForm: 'Testing the terminal' }
              : task,
          )}
        />
      </MonitorViewportProvider>
    );
    const view = renderRealTty(panel(false), { columns: 40, rows: 12 });
    try {
      await settle();
      expect(view.lastFrame()).toContain('Mobile');
      expect(view.lastFrame()).toContain('Web');
      view.stdin.write('\x1b[B');
      await settle();
      expect(view.lastFrame()).toMatch(/› +2\./u);
      view.rerender(panel(true));
      await settle();
      const frame = view.lastFrame();
      expect(frame).toMatch(/› +2\..*Testing the terminal/u);
      expect(frame).not.toContain('Alt+PgUp');
      expect(frame.split('\n').length).toBeLessThanOrEqual(12);
    } finally {
      view.unmount();
    }
  });

  it.each([
    [32, 8],
    [40, 12],
    [80, 20],
  ])('keeps progress and goal controls at %ix%i', async (columns, rows) => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 9 }}>
        <GoalPanel
          goal={{
            goal: 'Make navigation clear',
            goalState: 'active',
            iterations: 5,
            progress: 45,
            progressTrend: 'steady',
            deliverables: ['[x] Initial review', '(done) Design', 'Testing', 'Rollout'],
          }}
          onCoordinatorStart={noop}
        />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle();
      const frame = view.lastFrame();
      expect(frame).toContain('45%');
      expect(frame).toContain('DELIVERABLES 2/4');
      expect(frame).toContain('Initial review');
      expect(frame).not.toMatch(/✓ (?:\[x\]|\(done\))/u);
      expect(frame).toContain('C start coordinator');
      expect(frame).toContain('Esc');
      expect(frame).not.toContain('Alt+PgUp');
      expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
      for (const line of frame.split('\n')) expect(displayWidth(line)).toBeLessThanOrEqual(columns);
    } finally {
      view.unmount();
    }
  });
});

describe('F7 and F10 with constrained space', () => {
  it.each([
    [32, 8],
    [40, 12],
    [80, 18],
  ])('keeps session rows together at %ix%i', async (columns, rows) => {
    const sessions = Array.from({ length: 16 }, (_, i) => ({
      sessionId: 'session-long-name-' + i,
      projectName: 'Project 資料 ' + i,
      projectSlug: 'project',
      projectRoot: 'D:/project',
      workingDir: 'D:/project/packages/tui',
      gitBranch: 'feat/compact-terminal-layout',
      pid: 4242,
      status: 'active',
      startedAt: new Date().toISOString(),
      agentCount: 1,
      agents: [
        {
          id: 'one',
          name: 'Review',
          status: 'running',
          currentTool: 'grep',
          iterations: 18,
          toolCalls: 26,
          lastActivityAt: '',
        },
      ],
    }));
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 10 }}>
        <SessionsPanel sessions={sessions} selected={8} busy={false} projectRoot="D:/project" />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle();
      const frame = view.lastFrame();
      expect(frame).toMatch(/› .*8.*active/);
      expect(frame).toContain('PID 4242');
      expect(frame).toContain('grep');
      expect(frame).toContain('Open elsewhere');
      expect(frame).not.toContain('Alt+PgUp');
      expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
      for (const row of frame.split('\n')) expect(displayWidth(row)).toBeLessThanOrEqual(columns);
    } finally {
      view.unmount();
    }
  });

  it('keeps confirmation controls visible even in a short session panel', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns: 40, rows: 7, functionKey: 10 }}>
        <SessionsPanel
          sessions={[]}
          selected={0}
          busy={false}
          resumeConfirm={{ sessionName: 'Project 資料 '.repeat(6) + 'target' }}
        />
      </MonitorViewportProvider>,
      { columns: 40, rows: 7 },
    );
    try {
      await settle();
      expect(view.lastFrame()).toContain('target');
      expect(view.lastFrame()).toContain('Enter confirms · Esc cancels');
    } finally {
      view.unmount();
    }
  });

  it('shows the end of a long message and cancels clear confirmation on navigation', async () => {
    const clear = vi.fn();
    const items = Array.from({ length: 10 }, (_, i) => ({
      id: i,
      displayText: 'Review the settings screen and update the status line ' + i,
      blocks: [],
      shouldRefine: true,
    }));
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns: 40, rows: 12, functionKey: 7 }}>
        <QueuePanel
          items={items}
          onClear={clear}
          onEdit={noop}
          onDelete={noop}
          onToggleRefine={noop}
        />
      </MonitorViewportProvider>,
      { columns: 40, rows: 12 },
    );
    try {
      await settle();
      expect(view.lastFrame()).toContain('line 0 · refine');
      expect(view.lastFrame()).not.toContain('WAIT');
      view.stdin.write('c');
      await settle();
      expect(view.lastFrame()).toContain('x cancel');
      view.stdin.write('\x1b[B');
      await settle();
      expect(view.lastFrame()).toContain('line 1 · refine');
      view.stdin.write('c');
      await settle();
      expect(clear).not.toHaveBeenCalled();
      view.stdin.write('c');
      await settle();
      expect(clear).toHaveBeenCalledOnce();
    } finally {
      view.unmount();
    }
  });
});
const panels = [
  [
    'F1',
    'PROJECTS',
    () => (
      <ProjectPicker
        items={Array.from({ length: 25 }, (_, i) => ({
          key: `p${i}`,
          label: `project-${i} 界面 👩‍💻`,
          kind: 'project' as const,
        }))}
        selected={18}
        filter=""
      />
    ),
  ],
  [
    'F2',
    'FLEET CONTROL',
    () => (
      <FleetMonitor
        entries={{}}
        totalCost={0}
        totalTokens={{ input: 0, output: 0 }}
        maxConcurrent={4}
        nowTick={1000}
      />
    ),
  ],
  [
    'F3',
    'AGENTS',
    () => <AgentsMonitor entries={{}} totalCost={0} nowTick={1000} onClose={noop} />,
  ],
  ['F4', 'WORKTREES', () => <WorktreeMonitor events={[]} nowTick={1000} onClose={noop} />],
  [
    'F5',
    'PLAN',
    () => <PlanPanel projectRoot="D:/nonexistent-fpanel-layout" sessionId={null} onClose={noop} />,
  ],
  [
    'F6',
    'TODOS',
    () => (
      <TodosMonitor
        todos={Array.from({ length: 24 }, (_, i) => ({
          id: String(i),
          content: `Task ${i} 界面`,
          status: 'pending' as const,
        }))}
      />
    ),
  ],
  [
    'F7',
    'MESSAGE QUEUE',
    () => (
      <QueuePanel
        items={Array.from({ length: 24 }, (_, i) => ({
          id: i,
          displayText: `queued message ${i} 界面`,
          blocks: [],
        }))}
      />
    ),
  ],
  ['F8', 'PROCESSES', () => <ProcessListMonitor />],
  [
    'F9',
    'GOAL',
    () => (
      <GoalPanel
        goal={{
          goal: 'Finish the panel audit',
          goalState: 'active',
          iterations: 2,
          deliverables: Array.from({ length: 20 }, (_, i) => `Deliverable ${i}`),
        }}
      />
    ),
  ],
  ['F10', 'SESSIONS', () => <SessionsPanel sessions={[]} busy={false} selected={0} />],
  [
    'F11',
    'COORDINATOR',
    () => (
      <CoordinatorPanel coordinator={createTestState().coordinator} nowTick={1000} onClose={noop} />
    ),
  ],
  [
    'F12',
    'KANBAN',
    () => (
      <KanbanPanel
        projectRoot="D:/nonexistent-fpanel-layout"
        sessionId="layout-test"
        onClose={noop}
      />
    ),
  ],
] as const;

describe.each([
  [120, 40],
  [80, 24],
  [52, 16],
  [40, 12],
])('F-key panels at %ix%i', (columns, rows) => {
  it.each(panels)(
    '%s keeps its title and exit control inside the viewport',
    async (_key, title, element) => {
      const view = renderRealTty(
        <MonitorViewportProvider value={{ columns, rows }}>{element()}</MonitorViewportProvider>,
        { columns, rows },
      );
      try {
        await settle(100);
        const frame = view.lastFrame();
        expect(frame).toContain(title);
        expect(frame).toContain('Esc');
        const selected = {
          F1: 'project-18',
          F6: 'Task 0',
          F7: 'queued message 0',
          F9: 'Deliverable 0',
        }[_key as string];
        if (selected) expect(frame).toContain(selected);
        const lines = frame.trimEnd().split('\n');
        expect(lines.length).toBeLessThanOrEqual(rows);
        expect(Math.max(...lines.map(displayWidth))).toBeLessThanOrEqual(columns);
      } finally {
        view.unmount();
      }
    },
  );
});

describe('modified keys are not panel letter actions', () => {
  it('Ctrl+C does not start the F9 coordinator', async () => {
    const start = vi.fn();
    const view = render(
      <GoalPanel
        goal={{ goal: 'mission', goalState: 'active', iterations: 0 }}
        onCoordinatorStart={start}
      />,
    );
    try {
      await settle();
      view.stdin.write('\x03');
      await settle();
      expect(start).not.toHaveBeenCalled();
      view.stdin.write('c');
      await settle();
      expect(start).toHaveBeenCalledOnce();
    } finally {
      view.unmount();
    }
  });
  it('Ctrl+D does not delete a queued message', async () => {
    const remove = vi.fn();
    const view = render(
      <QueuePanel items={[{ id: 1, displayText: 'keep', blocks: [] }]} onDelete={remove} />,
    );
    try {
      await settle();
      view.stdin.write('\x04');
      await settle();
      expect(remove).not.toHaveBeenCalled();
      view.stdin.write('d');
      await settle();
      expect(remove).toHaveBeenCalledOnce();
    } finally {
      view.unmount();
    }
  });
});

describe('panel overflow access', () => {
  it('scrolls on the same wheel report when its escape prefix is split across reads', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns: 52, rows: 12 }}>
        <MonitorShell title="LONG PANEL" icon="+" accent="cyan" footer={<Text>Esc close</Text>}>
          {Array.from({ length: 30 }, (_, i) => (
            <Text key={i}>content-row-{i}</Text>
          ))}
        </MonitorShell>
      </MonitorViewportProvider>,
      { columns: 52, rows: 12 },
    );
    try {
      await vi.waitFor(() => expect(view.lastFrame()).toContain('scroll 0/'));
      const down = '\x1b[<65;10;4M';
      view.stdin.write(down);
      await vi.waitFor(() => expect(view.lastFrame()).toContain('scroll 3/'));
      view.stdin.write(down.slice(0, 2));
      view.stdin.write(down.slice(2));
      await vi.waitFor(() => expect(view.lastFrame()).toContain('scroll 6/'));
      view.stdin.write('\x1b[200~pasted text');
      view.stdin.write(down);
      view.stdin.write(`\x1b[201~${down}`);
      await vi.waitFor(() => expect(view.lastFrame()).toContain('scroll 9/'));
    } finally {
      view.unmount();
    }
  });

  it('scrolls hidden content with Alt+PgDn and wheel while keeping the frame controls visible', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns: 52, rows: 12 }}>
        <MonitorShell title="LONG PANEL" icon="+" accent="cyan" footer={<Text>Esc close</Text>}>
          {Array.from({ length: 30 }, (_, i) => (
            <Text key={i}>content-row-{i}</Text>
          ))}
        </MonitorShell>
      </MonitorViewportProvider>,
      { columns: 52, rows: 12 },
    );
    try {
      await settle(100);
      expect(view.lastFrame()).toContain('Alt+PgUp/Dn');
      expect(view.lastFrame()).not.toContain('content-row-29');
      for (let i = 0; i < 12; i++) {
        view.stdin.write('\x1b[6;3~');
        await settle();
      }
      expect(view.lastFrame()).toContain('content-row-29');
      expect(view.lastFrame()).toContain('LONG PANEL');
      expect(view.lastFrame()).toContain('Esc close');
      view.stdin.write('\x1b[<64;10;4M');
      await settle();
      expect(view.lastFrame()).not.toContain('content-row-29');
      expect(view.lines().length).toBeLessThanOrEqual(12);
    } finally {
      view.unmount();
    }
  });
});

describe('foreground prompt ownership', () => {
  it('suspends both queue navigation and actions until the prompt closes', async () => {
    const remove = vi.fn();
    const panel = (active: boolean) => (
      <PanelInputProvider value={active}>
        <QueuePanel
          items={[
            { id: 1, displayText: 'first', blocks: [] },
            { id: 2, displayText: 'second', blocks: [] },
          ]}
          onDelete={remove}
        />
      </PanelInputProvider>
    );
    const view = render(panel(false));
    try {
      await settle();
      view.stdin.write('\x1b[B');
      view.stdin.write('d');
      await settle();
      expect(remove).not.toHaveBeenCalled();
      view.rerender(panel(true));
      await settle();
      view.stdin.write('d');
      await settle();
      expect(remove).toHaveBeenCalledWith(0);
    } finally {
      view.unmount();
    }
  });
});
