import type { SkillEntry } from '@wrongstack/contracts/types';
import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import { councilSeatLine } from '../src/components/history/entry-helpers.js';
import { ResourceMenu } from '../src/components/resource-menu.js';
import { SddBoardOverlay } from '../src/components/sdd-board-overlay.js';
import { SkillPicker } from '../src/components/skill-picker.js';
import { renderBoardsList } from '../src/kanban-reports.js';
import type { ResourceMenuSnapshot } from '../src/ui-contracts.js';

/** A lone half of a surrogate pair: ill-formed UTF-16 that renders as U+FFFD and fails strict JSON. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

/**
 * `prefix` ASCII chars, then an emoji (two UTF-16 units), then a tail. These helpers cap with
 * `slice(0, max - 1)`, so `prefix = max - 2` puts the cut exactly between the emoji's halves.
 */
const straddle = (prefix: number): string => `${'a'.repeat(prefix)}😀tail-tail`;

describe('display truncation never leaves a lone surrogate', () => {
  it('councilSeatLine: a free-text stance cut inside an emoji', () => {
    // SEAT_VERDICT_MAX is 60 -> slice(0, 59).
    const line = councilSeatLine({
      persona: 'skeptic',
      status: 'valid',
      stance: straddle(58),
    } as never);
    expect(line).not.toMatch(LONE_SURROGATE);
    expect(line).toContain(`${'a'.repeat(58)}…`);
  });

  it('renderBoardsList: a board title cut inside an emoji', () => {
    // width 80 -> titleWidth 36 -> slice(0, 35).
    const out = renderBoardsList(
      [
        {
          id: 'board-12345',
          title: straddle(34),
          updatedAt: '2026-01-01T00:00:00.000Z',
          taskCount: 1,
          completedTaskCount: 0,
        } as never,
      ],
      80,
    );
    expect(out).not.toMatch(LONE_SURROGATE);
    expect(out).toContain(`${'a'.repeat(34)}…`);
  });

  it('SddBoardOverlay: a snapshot title cut inside an emoji', () => {
    // clip(snapshot.title, 32) -> slice(0, 31).
    const snapshot = {
      title: straddle(30),
      status: 'running',
      wave: 0,
      columns: [{ label: 'Start', taskIds: ['t1'] }],
      tasks: [
        {
          id: 'task-1',
          shortId: 't1',
          title: 'Research',
          displayStatus: 'in_progress' as const,
          priority: 'high',
          deps: [],
          agentName: 'agent-1',
          retries: 0,
        },
      ],
      progress: { total: 1, completed: 0, inProgress: 1, failed: 0, percentComplete: 0 },
      feed: [],
    };
    const view = render(React.createElement(SddBoardOverlay, { snapshot } as never));
    const frame = view.lastFrame() ?? '';
    view.unmount();
    // The header shares a flex row, so Ink may wrap the title: assert well-formedness only.
    expect(frame).not.toMatch(LONE_SURROGATE);
  });

  it('ResourceMenu: an item summary cut inside an emoji', () => {
    // truncate(item.summary, 48) -> slice(0, 47).
    const snapshot: ResourceMenuSnapshot = {
      id: 'provider-status',
      title: 'Provider health',
      items: [{ id: 'one', label: 'one', status: 'good', summary: straddle(46), details: [] }],
    };
    const view = render(
      React.createElement(ResourceMenu, { snapshot, selected: 0, columns: 0, maxRows: 12 }),
    );
    const frame = view.lastFrame() ?? '';
    view.unmount();
    expect(frame).not.toMatch(LONE_SURROGATE);
    expect(frame).toContain(`${'a'.repeat(46)}…`);
  });

  it('SkillPicker: a skill trigger cut inside an emoji', () => {
    // truncate(entry.trigger, 44) -> slice(0, 43).
    const entries: SkillEntry[] = [
      { name: 'one', trigger: straddle(42), scope: [], source: 'project', path: 'D:/p/SKILL.md' },
    ];
    const view = render(
      React.createElement(SkillPicker, { entries, selected: 0, columns: 60, maxRows: 12 }),
    );
    const frame = view.lastFrame() ?? '';
    view.unmount();
    expect(frame).not.toMatch(LONE_SURROGATE);
    expect(frame).toContain(`${'a'.repeat(42)}…`);
  });
});
