import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MonitorViewportProvider } from '../src/components/monitor-shell.js';
import { ProcessListMonitor } from '../src/components/process-list.js';
import { displayWidth } from '../src/terminal-width.js';
import { renderRealTty, settle } from './helpers/real-tty.js';

const registry = vi.hoisted(() => ({
  list: vi.fn(),
  stats: () => ({ breaker: { state: 'closed' } }),
  kill: vi.fn(() => true),
  killAll: vi.fn(() => []),
}));
vi.mock('@wrongstack/tools', () => ({ getProcessRegistry: () => registry }));

function jobs() {
  return Array.from({ length: 8 }, (_, index) => ({
    pid: 34000 + index,
    startedAt: Date.now() - 120000,
    name: 'bash',
    protected: index === 1,
    killed: false,
    background: index % 2 === 0,
    command: 'bun run test packages/tui/tests/資料/long-test-' + index + '.tsx',
  }));
}

function show(columns = 40, rows = 12) {
  return renderRealTty(
    <MonitorViewportProvider value={{ columns, rows, functionKey: 8 }}>
      <ProcessListMonitor />
    </MonitorViewportProvider>,
    { columns, rows },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  registry.list.mockReturnValue(jobs());
});

describe('F8 process monitor', () => {
  it.each([
    [32, 8],
    [40, 12],
    [80, 18],
  ])('fits PID, command and status at %ix%i', async (columns, rows) => {
    const view = show(columns, rows);
    try {
      await settle();
      const frame = view.lastFrame();
      expect(frame).toMatch(/› 34000 .*background/);
      expect(frame).toContain('0.tsx');
      expect(frame).toContain('Esc');
      expect(frame).not.toContain('Alt+PgUp');
      expect(frame.split('\n').length).toBeLessThanOrEqual(rows);
      for (const line of frame.split('\n')) expect(displayWidth(line)).toBeLessThanOrEqual(columns);
    } finally {
      view.unmount();
    }
  });

  it('does not offer stop on protected rows, and cancels a bulk action', async () => {
    const view = show();
    try {
      await settle();
      view.stdin.write('\x1b[B');
      await settle();
      expect(view.lastFrame()).toMatch(/› 34001 .*protected/);
      expect(view.lastFrame()).not.toContain('Enter stop');
      view.stdin.write('\r');
      await settle();
      expect(view.lastFrame()).not.toContain('confirm');
      view.stdin.write('a');
      await settle();
      expect(view.lastFrame()).toContain('Stop all 7 eligible?');
      expect(view.lastFrame()).toContain('N cancel');
      view.stdin.write('n');
      await settle();
      expect(registry.killAll).not.toHaveBeenCalled();
      expect(registry.kill).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });

  it.each(['single', 'bulk'])(
    'cancels a stale %s confirmation even when the PID is reused',
    async (kind) => {
      const processes = jobs();
      registry.list.mockReturnValue(processes);
      const view = show();
      try {
        await settle();
        view.stdin.write(kind === 'single' ? '\r' : 'a');
        await settle();
        expect(view.lastFrame()).toContain('confirm');
        processes[0]!.startedAt += 100;
        view.stdin.write('y');
        await settle();
        expect(view.lastFrame()).toContain('Process list changed');
        expect(registry.kill).not.toHaveBeenCalled();
        expect(registry.killAll).not.toHaveBeenCalled();
      } finally {
        view.unmount();
      }
    },
  );

  it('keeps focus on a process when earlier rows disappear and stops only after confirmation', async () => {
    const processes = jobs();
    registry.list.mockReturnValue(processes);
    const view = show();
    try {
      await settle();
      for (let i = 0; i < 2; i++) {
        view.stdin.write('\x1b[B');
        await settle();
      }
      processes.shift();
      view.stdin.write('\r');
      await settle();
      expect(view.lastFrame()).toContain('Stop PID 34002?');
      expect(registry.kill).not.toHaveBeenCalled();
      view.stdin.write('y');
      await settle();
      expect(registry.kill).toHaveBeenCalledWith(34002, undefined);
      expect(view.lastFrame()).toMatch(/› 34002 /);
    } finally {
      view.unmount();
    }
  });
});
