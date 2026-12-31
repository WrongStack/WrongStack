import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitorViewportProvider } from '../src/components/monitor-shell.js';
import { PlanPanel } from '../src/components/plan-panel.js';
import { WorktreeMonitor } from '../src/components/worktree-monitor.js';
import { displayWidth } from '../src/terminal-width.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

const files = vi.hoisted(() => ({ read: vi.fn(), stat: vi.fn() }));
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, stat: files.stat, readFile: files.read };
});

const lanes = Array.from({ length: 9 }, (_, i) => ({
  kind: 'allocated' as const,
  at: 1000 + 100 * i,
  handleId: 'h' + i,
  ownerLabel: 'worker ' + i,
  branch: 'wstack/ap/terminal-layout-review-' + i,
  baseBranch: 'main',
}));
const events = [
  ...lanes,
  {
    kind: 'conflict' as const,
    at: 3200,
    handleId: 'h8',
    conflictFiles: [
      'packages/tui/src/components/layout.tsx',
      'packages/tui/src/components/controls.tsx',
    ],
  },
];
const plan = (title: string) =>
  JSON.stringify({
    title,
    items: Array.from({ length: 16 }, (_, i) => ({
      id: String(i),
      title: title + ' step ' + i,
      status: i === 2 ? 'in_progress' : i === 1 ? 'done' : 'open',
      details: 'Details ' + i,
    })),
  });

beforeEach(() => {
  files.stat.mockReset().mockResolvedValue({ mtimeMs: 5, size: 100 });
  files.read
    .mockReset()
    .mockImplementation(async (file: string) =>
      plan(file.endsWith('backlog.plan.json') ? 'Project' : 'Session'),
    );
});

function fits(frame: string, columns: number, rows: number) {
  expect(frame).not.toContain('Alt+PgUp/Dn');
  expect(frame).toContain('Esc');
  expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
  for (const line of frame.split('\n')) expect(displayWidth(line)).toBeLessThanOrEqual(columns);
}

describe.each([
  [32, 8],
  [40, 12],
  [80, 18],
  [110, 24],
])('F4 and F5 at %ix%i', (columns, rows) => {
  it('keeps the selected branch and conflict visible', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 4 }}>
        <WorktreeMonitor events={events} nowTick={5500} onClose={() => {}} />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle();
      const frame = view.lastFrame();
      fits(frame, columns, rows);
      expect(frame).toMatch(/› .*review-8/);
      expect(frame).toContain('layout.tsx');
      if (columns === 32) expect(frame).toContain('layout.tsx +1');
      else expect(frame).toContain('controls.tsx');
      expect(frame).toMatch(/conflict/i);
      view.stdin.write('\x1b[A');
      await settle();
      expect(view.lastFrame()).toMatch(/› .*review-7/);
      expect(view.lastFrame()).not.toContain('layout.tsx');
    } finally {
      view.unmount();
    }
  });

  it('shows the project plan without offering a nonexistent session', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 5 }}>
        <PlanPanel projectRoot="D:/sample" sessionId={null} onClose={() => {}} />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle(90);
      const frame = view.lastFrame();
      fits(frame, columns, rows);
      expect(frame).toContain('PROJECT');
      expect(frame).toContain('Project step 2');
      expect(frame).not.toContain('S session');
      view.stdin.write('\x1b[B');
      await settle();
      expect(view.lastFrame()).toContain('Details 0');
    } finally {
      view.unmount();
    }
  });
});

it('distinguishes malformed plan data from a missing file', async () => {
  files.read.mockResolvedValueOnce('{"items":[null]}');
  const view = renderRealTty(
    <PlanPanel projectRoot="D:/sample" sessionId={null} onClose={() => {}} />,
    { columns: 80, rows: 18 },
  );
  try {
    await settle(90);
    expect(view.lastFrame()).toContain('Invalid plan format');
    expect(view.lastFrame()).not.toContain('No plan items');
  } finally {
    view.unmount();
  }
});

it('ignores a late session read after switching to project scope', async () => {
  let release!: (value: string) => void;
  files.read.mockImplementationOnce(
    () =>
      new Promise<string>((resolve) => {
        release = resolve;
      }),
  );
  const view = renderRealTty(
    <PlanPanel projectRoot="D:/sample" sessionId="session-a" onClose={() => {}} />,
    { columns: 80, rows: 24 },
  );
  try {
    await settle(80);
    expect(files.read).toHaveBeenCalledOnce();
    view.stdin.write('s');
    await settle(80);
    expect(view.lastFrame()).toContain('Project step 2');
    release(plan('Session'));
    await settle(80);
    expect(view.lastFrame()).toContain('Project step 2');
    expect(view.lastFrame()).not.toContain('Session step');
  } finally {
    view.unmount();
  }
});
