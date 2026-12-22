/**
 * Done-marker classification across the goal TUI surfaces.
 *
 * Contract: a deliverable is done only when its marker (✅ / [x] / [✓] /
 * (done)) is a PREFIX — canonical DONE_PREFIX in
 * packages/core/src/storage/goal-coordination.ts; every producer writes
 * `✅ ${item}`. These tests pin that ✅/(done) appearing MID-STRING in a
 * pending deliverable never counts as done in:
 *   - GoalPanel (F9 overlay checklist, goal-panel.tsx isDone)
 *   - GoalPanelSidebar (DELIVERABLES badge + row state, sidebar-panels-task.tsx)
 */
import { render } from 'ink-testing-library';
import React from 'react';
import { describe, expect, it } from 'vitest';
import type { GoalSummary } from '../src/app-state.js';
import { GoalPanel } from '../src/components/goal-panel.js';
import { GoalPanelSidebar } from '../src/components/sidebar-panels-task.js';
import { waitForFrame } from './helpers/frame-wait.js';

const PENDING_WITH_MIDSTRING_EMOJI = 'Mention ✅ in the changelog';
const PENDING_WITH_MIDSTRING_DONE = 'Migrate the (done) callback';

describe('GoalPanel deliverable done-marker', () => {
  it('keeps a mid-string ✅ deliverable pending', async () => {
    const view = render(
      React.createElement(GoalPanel, {
        goal: {
          goal: 'Build a REST API',
          goalState: 'active',
          iterations: 0,
          deliverables: [PENDING_WITH_MIDSTRING_EMOJI, 'Write tests'],
        } as GoalSummary,
      }),
    );
    const frame = await waitForFrame(view, (f) => f.includes('DELIVERABLES'));
    expect(frame).toContain('DELIVERABLES 0/2');
    expect(frame).toContain(`○ ${PENDING_WITH_MIDSTRING_EMOJI}`);
    expect(frame).not.toContain(`✓ ${PENDING_WITH_MIDSTRING_EMOJI}`);
    view.unmount();
  });

  it('marks prefix ✅ deliverables done (control)', async () => {
    const view = render(
      React.createElement(GoalPanel, {
        goal: {
          goal: 'Build a REST API',
          goalState: 'active',
          iterations: 0,
          deliverables: ['✅ Ship v1', 'Write tests'],
        } as GoalSummary,
      }),
    );
    const frame = await waitForFrame(view, (f) => f.includes('DELIVERABLES'));
    expect(frame).toContain('DELIVERABLES 1/2');
    // GoalPanel renders the raw deliverable text (prefix marker included)
    // next to its own state marker.
    expect(frame).toContain('✓ ✅ Ship v1');
    expect(frame).toContain('○ Write tests');
    view.unmount();
  });
});

describe('GoalPanelSidebar deliverables badge', () => {
  it('counts a mid-string (done) deliverable as pending', async () => {
    const view = render(
      React.createElement(GoalPanelSidebar, {
        goal: {
          goal: 'Build a REST API',
          goalState: 'active',
          iterations: 0,
          deliverables: [PENDING_WITH_MIDSTRING_DONE, 'Write tests'],
        } as GoalSummary,
        coordinatorRunning: false,
        width: 48,
      }),
    );
    const frame = await waitForFrame(view, (f) => f.includes('DELIVERABLES'));
    expect(frame).toContain('0/2');
    expect(frame).not.toContain('1/2');
    view.unmount();
  });

  it('counts a prefix ✅ deliverable as done (control)', async () => {
    const view = render(
      React.createElement(GoalPanelSidebar, {
        goal: {
          goal: 'Build a REST API',
          goalState: 'active',
          iterations: 0,
          deliverables: ['✅ Ship v1', 'Write tests'],
        } as GoalSummary,
        coordinatorRunning: false,
        width: 48,
      }),
    );
    const frame = await waitForFrame(view, (f) => f.includes('DELIVERABLES'));
    expect(frame).toContain('1/2');
    view.unmount();
  });
});
