import { describe, expect, it, vi } from 'vitest';
import { App } from '../src/app.js';
import { createAppJourney, waitForJourney } from './helpers/app-journey-harness.js';
import { renderRealTty } from './helpers/real-tty.js';

describe('TUI workflow tag picker', () => {
  it('inserts typed tags with Enter or Tab before a later Enter sends the prompt', async () => {
    const { agent, props } = createAppJourney();
    const view = renderRealTty(<App {...props} enhanceEnabled={false} />, {
      columns: 84,
      rows: 24,
    });
    try {
      view.stdin.write('Review the importer. :pla');
      await waitForJourney(
        () => view.lastFrame().includes('Workflow tags') && view.lastFrame().includes(':plan:'),
      );

      view.stdin.write('\r');
      view.stdin.write('\n');
      await waitForJourney(
        () => view.lastFrame().includes(':plan:') && !view.lastFrame().includes('Workflow tags'),
      );
      expect(agent.run).not.toHaveBeenCalled();

      view.stdin.write(':kan');
      await waitForJourney(
        () => view.lastFrame().includes('Workflow tags') && view.lastFrame().includes(':kanban:'),
      );
      view.stdin.write('\t');
      await waitForJourney(
        () =>
          view.lastFrame().includes(':plan: :kanban:') &&
          !view.lastFrame().includes('Workflow tags'),
      );

      view.stdin.write('\r');
      await waitForJourney(() => vi.mocked(agent.run).mock.calls.length === 1);
      expect(vi.mocked(agent.run).mock.calls[0]?.[0]).toEqual([
        { type: 'text', text: 'Review the importer.\n\n:plan: :kanban:' },
      ]);
    } finally {
      view.unmount();
    }
  });

  it('navigates and dismisses the compact picker without changing the draft', async () => {
    const { agent, props } = createAppJourney();
    const view = renderRealTty(<App {...props} enhanceEnabled={false} />, {
      columns: 28,
      rows: 14,
    });
    try {
      view.stdin.write('Review :');
      await waitForJourney(() => view.lastFrame().includes(':subagents:'));
      view.stdin.write('\u001b[B');
      await waitForJourney(() => view.lastFrame().includes(':solo:'));
      view.stdin.write('\u001b');
      await waitForJourney(
        () => view.lastFrame().includes('Review :') && !view.lastFrame().includes(':solo:'),
      );
      expect(agent.run).not.toHaveBeenCalled();
    } finally {
      view.unmount();
    }
  });
});
