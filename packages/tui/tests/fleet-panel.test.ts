import type { TodoItem } from '@wrongstack/core/agent';
import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import type { FleetEntry } from '../src/app-reducer.js';
import {
  activityText,
  buildSwarmGrid,
  buildTodoPreviewRows,
  FleetPanel,
  selectSwarmEntries,
  swarmColumnCount,
  truncToWidth,
} from '../src/components/fleet-panel.js';

function entry(over: Partial<FleetEntry> & Pick<FleetEntry, 'id' | 'status'>): FleetEntry {
  const { id, status, ...rest } = over;
  return {
    id,
    name: id,
    status,
    streamingText: '',
    iterations: 0,
    toolCalls: 0,
    recentTools: [],
    recentMessages: [],
    cost: 0,
    startedAt: 0,
    lastEventAt: 0,
    ...rest,
  };
}

describe('FleetPanel swarm helpers', () => {
  it('truncates to the requested width without wrapping', () => {
    expect(truncToWidth('abcdef', 4)).toBe('abc…');
    expect(truncToWidth('abcdef', 1)).toBe('…');
    expect(truncToWidth('abc', 4)).toBe('abc');
  });

  it('chooses responsive columns capped for terminal readability', () => {
    expect(swarmColumnCount(40)).toBe(1);
    expect(swarmColumnCount(80)).toBe(2);
    expect(swarmColumnCount(160)).toBe(4);
    expect(swarmColumnCount(240)).toBe(4);
  });

  it('selects only active agents for the always-visible swarm', () => {
    const now = 200_000;
    const selected = selectSwarmEntries(
      {
        leader: entry({ id: 'leader', name: 'LEADER', status: 'running', startedAt: 1 }),
        done: entry({ id: 'done', status: 'success', lastEventAt: now - 10_000 }),
        stale: entry({ id: 'stale', status: 'failed', lastEventAt: now - 200_000 }),
        idle: entry({ id: 'idle', status: 'idle', startedAt: 2 }),
        run: entry({ id: 'run', status: 'running', startedAt: 3 }),
      },
      now,
      { includeLeader: false },
    );
    expect(selected.map((e) => e.id)).toEqual(['run']);
  });

  it('builds a bounded grid with an overflow cell', () => {
    const entries = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [
        `a${i}`,
        entry({ id: `a${i}`, status: 'running', startedAt: i, toolCalls: i }),
      ]),
    );
    const grid = buildSwarmGrid(entries, 100_000, 80, { maxRows: 2 });
    expect(grid.columns).toBe(2);
    expect(grid.rows).toHaveLength(2);
    expect(grid.rows.flat()).toHaveLength(4);
    expect(grid.rows.flat()[0]).toMatchObject({
      name: 'a0',
      statusLabel: 'LIVE',
      metrics: '0i · 0t',
    });
    expect(grid.rows.flat().at(-1)).toMatchObject({
      id: '__overflow',
      name: '5 MORE',
      statusLabel: 'HIDDEN',
    });
    expect(grid.overflow).toBe(5);
  });

  it('keeps leader at zero without skipping the first subagent index', () => {
    const grid = buildSwarmGrid(
      {
        leader: entry({ id: 'leader', name: 'LEADER', status: 'running', startedAt: 0 }),
        scout: entry({ id: 'scout', status: 'running', startedAt: 1 }),
      },
      2_000,
      80,
      { includeLeader: true },
    );

    expect(grid.rows.flat().map((cell) => cell.index)).toEqual(['00', '01']);
  });
});

describe('FleetPanel todo preview', () => {
  it('orders in-progress before pending and completed', () => {
    const todos: TodoItem[] = [
      { id: 'done', content: 'ship it', status: 'completed' },
      { id: 'todo', content: 'write tests', status: 'pending' },
      {
        id: 'doing',
        content: 'implement panel',
        activeForm: 'implementing panel',
        status: 'in_progress',
      },
    ];
    const rows = buildTodoPreviewRows(todos, 50, 3);
    expect(rows.map((r) => r.id)).toEqual(['doing', 'todo', 'done']);
    expect(rows[0]).toMatchObject({ marker: '●', text: 'implementing panel' });
  });

  it('adds an overflow row when todos exceed the preview limit', () => {
    const todos: TodoItem[] = Array.from({ length: 7 }, (_, i) => ({
      id: `t${i}`,
      content: `task ${i}`,
      status: 'pending',
    }));
    const rows = buildTodoPreviewRows(todos, 30, 5);
    expect(rows).toHaveLength(6);
    expect(rows.at(-1)).toMatchObject({ id: '__todo_overflow', text: '2 more missions' });
  });
});

describe('FleetPanel activityText', () => {
  const now = 10_000;

  it('returns empty for a running subagent with no tool calls', () => {
    expect(
      activityText(
        entry({
          id: 'idle-runner',
          status: 'running',
          startedAt: 5_000,
          streamingText: 'thinking about the problem',
          recentTools: [],
          recentMessages: [{ text: 'hello', at: now - 1000 }],
        }),
        now,
      ),
    ).toBe('');
  });

  it('ignores streaming text to prevent flicker', () => {
    // A subagent actively streaming text should NOT show it — the old
    // behavior rendered `› <streaming>` which flickered as deltas arrived.
    expect(
      activityText(
        entry({
          id: 'streaming-runner',
          status: 'running',
          startedAt: 5_000,
          streamingText: 'partial response text streaming in',
          recentTools: [],
        }),
        now,
      ),
    ).toBe('');
  });

  it('ignores recent messages to prevent flicker', () => {
    expect(
      activityText(
        entry({
          id: 'msg-runner',
          status: 'running',
          startedAt: 5_000,
          recentMessages: [{ text: 'a message snippet', at: now - 500 }],
          recentTools: [],
        }),
        now,
      ),
    ).toBe('');
  });

  it('shows the active tool when one is running', () => {
    const text = activityText(
      entry({
        id: 'busy-runner',
        status: 'running',
        startedAt: 5_000,
        currentTool: { name: 'read', startedAt: 8_000 },
      }),
      now,
    );
    expect(text).toContain('read');
    expect(text.length).toBeGreaterThan(0);
  });

  it('shows the most recent completed tool', () => {
    expect(
      activityText(
        entry({
          id: 'post-tool-runner',
          status: 'running',
          startedAt: 5_000,
          recentTools: [{ name: 'grep', ok: true, at: 7_000, durationMs: 200 }],
          recentMessages: [{ text: 'should not appear', at: now - 100 }],
          streamingText: 'should not appear either',
        }),
        now,
      ),
    ).toBe('✓ grep');
  });
});

describe('FleetPanel render', () => {
  it('renders the mission-control hierarchy and integrated queue', () => {
    const entries = {
      researcher: entry({
        id: 'researcher',
        name: 'Researcher',
        status: 'running',
        startedAt: 1_000,
        iterations: 3,
        toolCalls: 7,
        currentTool: { name: 'grep', startedAt: 4_000 },
      }),
      builder: entry({
        id: 'builder',
        name: 'Builder',
        status: 'running',
        startedAt: 2_000,
        iterations: 2,
        toolCalls: 4,
        streamingText: 'assembling the new panel',
      }),
    };
    const todos: TodoItem[] = [
      {
        id: 'mission',
        content: 'Redesign Agent Swarm',
        activeForm: 'Redesigning Agent Swarm',
        status: 'in_progress',
      },
      { id: 'verify', content: 'Run visual checks', status: 'pending' },
    ];

    const view = render(
      React.createElement(FleetPanel, {
        entries,
        totalCost: 0.0123,
        todos,
        nowTick: 5_000,
      }),
    );
    const frame = view.lastFrame() ?? '';

    expect(frame).toContain('AGENT SWARM');
    expect(frame).toContain('parallel workspace');
    expect(frame).toContain('2 LIVE');
    expect(frame).toContain('Researcher');
    expect(frame).toContain('grep');
    expect(frame).toContain('Builder');
    expect(frame).toContain('MISSION QUEUE');
    expect(frame).toContain('Redesigning Agent Swarm');
    expect(frame).toContain('1 active · 1 queued · 0 done');

    view.unmount();
  });

  it('includes a lone running leader in LIVE, iteration, and tool totals', () => {
    const view = render(
      React.createElement(FleetPanel, {
        entries: {
          leader: entry({
            id: 'leader',
            name: 'LEADER',
            status: 'running',
            startedAt: 1_000,
            iterations: 2,
            toolCalls: 5,
          }),
        },
        totalCost: 0,
        nowTick: 5_000,
      }),
    );
    const frame = view.lastFrame() ?? '';

    expect(frame).toContain('AGENT SWARM');
    expect(frame).toContain('1 LIVE');
    expect(frame).toContain('2i · 5t');

    view.unmount();
  });
});
