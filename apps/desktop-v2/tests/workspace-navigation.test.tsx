import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { EngineTab } from '../src/engine-workspace-tabs';
import { WorkspaceNavigation } from '../src/WorkspaceNavigation';

function current(tab: EngineTab) {
  const html = renderToStaticMarkup(
    <WorkspaceNavigation
      tab={tab}
      pending={0}
      onSelect={vi.fn()}
      onTools={vi.fn()}
      onSettings={vi.fn()}
    />,
  );
  const buttons = html.match(/<button[^>]*aria-current="page"[^>]*>/g);
  expect(buttons).toHaveLength(1);
  return buttons?.[0];
}

describe('session navigation', () => {
  it('marks Tools for secondary views without competing with primary tabs', () => {
    for (const tab of [
      'skills',
      'history',
      'mcp-tasks',
      'processes',
      'side-effects',
      'mailbox',
      'kanban',
    ] as const) {
      expect(current(tab)).toContain('project-tools-button');
    }
    for (const tab of [
      'chat',
      'files',
      'changes',
      'plan',
      'context',
      'activity',
      'usage',
      'story',
    ] as const) {
      expect(current(tab)).not.toContain('project-tools-button');
    }
  });
});
