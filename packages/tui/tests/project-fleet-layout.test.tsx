import { describe, expect, it } from 'vitest';
import type { FleetEntry } from '../src/app-state.js';
import { FleetMonitor } from '../src/components/fleet-monitor.js';
import { MonitorViewportProvider } from '../src/components/monitor-shell.js';
import { ProjectPicker } from '../src/components/project-picker.js';
import { displayWidth } from '../src/terminal-width.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

function fits(frame: string, columns: number, rows: number) {
  expect(frame).not.toContain('Alt+PgUp/Dn');
  expect(frame).toContain('Esc');
  expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
  for (const line of frame.split('\n')) expect(displayWidth(line)).toBeLessThanOrEqual(columns);
}

it('keeps verdict and failures in view even with four body rows', async () => {
  const view = renderRealTty(
    <MonitorViewportProvider value={{ columns: 32, rows: 8, functionKey: 2 }}>
      <FleetMonitor
        entries={{
          ...entries,
          failed: {
            ...entries['worker-0']!,
            id: 'failed',
            status: 'failed',
            failureReason: 'Lost connection',
          },
        }}
        nowTick={6000}
        totalCost={0.25}
        maxConcurrent={20}
        collabSession={{
          sessionId: 'demo',
          bugCount: 3,
          planCount: 4,
          evalCount: 5,
          overallVerdict: 'needs_revision',
          timeline: [],
          startedAt: 1000,
        }}
      />
    </MonitorViewportProvider>,
    { columns: 32, rows: 8 },
  );
  try {
    await settle();
    const frame = view.lastFrame();
    fits(frame, 32, 8);
    expect(frame).toContain('NEEDS REVISION');
    expect(frame).toContain('1 failed');
    expect(frame).toContain('test-0');
  } finally {
    view.unmount();
  }
});

it('aligns wide worker telemetry across names, actions and models of different lengths', async () => {
  const data = {
    a: { ...entries['worker-0']!, name: '資料', model: 'gpt-5.4', provider: 'openai' },
    b: {
      ...entries['worker-1']!,
      name: 'reviewer',
      model: 'short',
      provider: 'local',
      currentTool: { name: 'run tests', startedAt: 3000 },
      iterations: 23,
    },
  };
  const view = renderRealTty(
    <MonitorViewportProvider value={{ columns: 110, rows: 20 }}>
      <FleetMonitor entries={data} nowTick={6000} totalCost={0.02} />
    </MonitorViewportProvider>,
    { columns: 110, rows: 20 },
  );
  try {
    await settle();
    const frame = view.lastFrame();
    fits(frame, 110, 20);
    const offset = (token: string) => {
      const line = frame.split('\n').find((row) => row.includes(token));
      expect(line).toBeDefined();
      return displayWidth(line?.split(token)[0] ?? '');
    };
    expect(offset('openai:gpt-5.4')).toBe(offset('local:short'));
    expect(offset('test-0')).toBe(offset('run tests'));
    expect(offset('L3 ')).toBe(offset('L23 '));
  } finally {
    view.unmount();
  }
});

const projects = ['desktop', 'webui', '資料', 'docs', 'cli', 'tools'].map((key) => ({
  key,
  label: 'WrongStack',
  kind: 'project' as const,
  subtitle: 'D:/Codebox/PROJECTS/' + key + '/src/WrongStack',
  meta: 'yesterday',
}));

const entries: Record<string, FleetEntry> = Object.fromEntries(
  Array.from({ length: 18 }, (_, index) => {
    const id = 'worker-' + index;
    return [
      id,
      {
        id,
        name: 'Windows-資料-reviewer-' + index,
        status: 'running',
        startedAt: 1000 + index,
        lastEventAt: 4000,
        iterations: 3,
        toolCalls: 7,
        currentTool: { name: 'test-' + index, startedAt: 2000 },
        cost: 0.01,
        recentTools: [],
        recentMessages: [],
        streamingText: '',
      },
    ];
  }),
);

describe.each([
  [32, 8],
  [40, 12],
  [80, 18],
  [110, 26],
])('project and fleet panels at %ix%i', (columns, rows) => {
  it('distinguishes identical labels with the same parent and preserves the raw selection index', async () => {
    const items = [
      projects[0]!,
      { key: '__divider__', kind: 'action' as const, label: '' },
      ...projects.slice(1),
    ];
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 1 }}>
        <ProjectPicker items={items} selected={2} filter="WrongStack" />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle();
      const frame = view.lastFrame();
      fits(frame, columns, rows);
      expect(frame).toMatch(/▎ WrongStack +webui/);
      expect(frame).toContain('webui/src/WrongStack');
      expect(frame).toContain('Esc clear');
      expect(frame).not.toContain('__divider__');
    } finally {
      view.unmount();
    }
  });

  it('pages through a large fleet with the current tool on each worker row', async () => {
    const view = renderRealTty(
      <MonitorViewportProvider value={{ columns, rows, functionKey: 2 }}>
        <FleetMonitor
          entries={entries}
          nowTick={6000}
          totalCost={0.18}
          maxConcurrent={20}
          totalTokens={{ input: 45000, output: 12000 }}
        />
      </MonitorViewportProvider>,
      { columns, rows },
    );
    try {
      await settle();
      const first = view.lastFrame();
      fits(first, columns, rows);
      expect(first).toContain('CAPACITY 18/20');
      expect(first).toContain('test-0');
      expect(first).toContain('PgUp/Dn');
      view.stdin.write('\x1b[6~');
      await settle();
      const second = view.lastFrame();
      fits(second, columns, rows);
      expect(second).not.toContain('test-0');
      expect(second).toContain('2/');
      view.stdin.write('\x1b[5~');
      await settle();
      expect(view.lastFrame()).toContain('test-0');
    } finally {
      view.unmount();
    }
  });
});

it('keeps the end of long filters visible when only actions remain', async () => {
  const view = renderRealTty(
    <MonitorViewportProvider value={{ columns: 40, rows: 10 }}>
      <ProjectPicker
        items={[{ key: 'new-session', kind: 'action', label: '+  Start new session' }]}
        selected={0}
        filter={'資料'.repeat(30) + 'missing'}
      />
    </MonitorViewportProvider>,
    { columns: 40, rows: 10 },
  );
  try {
    await settle();
    const frame = view.lastFrame();
    fits(frame, 40, 10);
    expect(frame).toContain('0 projects');
    expect(frame).toContain('missing▏');
    expect(frame).toContain('Enter new session');
  } finally {
    view.unmount();
  }
});
