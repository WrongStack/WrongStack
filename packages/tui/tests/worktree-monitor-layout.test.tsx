import type { WorktreeTimelineEvent } from '@wrongstack/contracts/types/worktree-timeline';
import { expect, it } from 'vitest';
import { MonitorViewportProvider } from '../src/components/monitor-shell.js';
import { WorktreeMonitor } from '../src/components/worktree-monitor.js';
import { renderRealTty } from './helpers/real-tty.js';

function show(events: WorktreeTimelineEvent[], columns: number, rows: number) {
  return renderRealTty(
    <MonitorViewportProvider value={{ columns, rows, functionKey: 4 }}>
      <WorktreeMonitor events={events} nowTick={5500} onClose={() => {}} />
    </MonitorViewportProvider>,
    { columns, rows },
  );
}

it.each([
  [40, 'waiting to merge'],
  [20, 'queued'],
] as const)('shows each live phase beside its branch at %i columns', async (columns, wait) => {
  const branches = ['one', 'two', 'tri', 'end'].map((branch, i) => ({
    kind: 'allocated' as const,
    handleId: branch,
    branch,
    at: 1000 + i,
  }));
  const view = show(
    [
      ...branches,
      { kind: 'committed', at: 2000, handleId: 'two', committed: true },
      { kind: 'merging', at: 3000, handleId: 'tri' },
      { kind: 'merged', at: 4000, handleId: 'end' },
    ],
    columns,
    12,
  );
  try {
    await view.waitUntilRenderFlush();
    const frame = view.lastFrame();
    expect(frame).toMatch(/end +merged/);
    expect(frame).toMatch(/one +working/);
    expect(view.lines().find((line) => line.includes('two'))).toContain(wait);
    expect(frame).toMatch(/tri +merging/);
    expect(frame).not.toContain('Alt+PgUp/Dn');
  } finally {
    view.unmount();
  }
});

it.each([
  [80, 14, 'src/a\\nb.ts, lib\\c\\rd.ts'],
  [32, 8, 'a\\nb.ts, c\\rd.ts'],
  [28, 8, 'a\\nb.ts +1'],
] as const)(
  'keeps multiline conflict paths on one row at %ix%i',
  async (columns, rows, expected) => {
    const lanes = Array.from({ length: 9 }, (_, i) => ({
      kind: 'allocated' as const,
      at: 1000 + i,
      handleId: `h${i}`,
      branch: `branch-${i}`,
    }));
    const view = show(
      [
        ...lanes,
        {
          kind: 'conflict',
          at: 3200,
          handleId: 'h8',
          conflictFiles: ['src/a\nb.ts', 'lib\\c\rd.ts'],
        },
      ],
      columns,
      rows,
    );
    try {
      await view.waitUntilRenderFlush();
      expect(view.lastFrame()).toContain(`conflicts ${expected}`);
      expect(view.lastFrame()).not.toContain('Alt+PgUp/Dn');
      expect(view.lines().length).toBeLessThanOrEqual(rows);
      if (columns === 80) expect(view.lastFrame()).toContain('waiting to merge');
    } finally {
      view.unmount();
    }
  },
);
