import type { EventBus } from '@wrongstack/contracts/kernel/events';
import { describe, expect, it, vi } from 'vitest';
import { SddBoardProjector } from '../src/sdd-board-projector.js';

describe('SddBoardProjector post-dispose regression', () => {
  it('ignores refresh() after dispose()', () => {
    const emit = vi.fn();
    const events = { on: () => () => {}, emit } as unknown as EventBus;
    const store = {
      saveSnapshot: vi.fn(async () => undefined),
      appendEvent: () => Promise.resolve(),
    };

    const projector = new SddBoardProjector({
      runId: 'run-1',
      events,
      store: store as never,
      graph: { nodes: new Map(), edges: [] } as never,
      tracker: { subscribe: () => () => {}, snapshot: () => ({ counts: {}, tasks: [] }) } as never,
      specTitle: 't',
      specPath: 's.md',
    });

    projector.refresh();
    expect(emit).toHaveBeenCalledTimes(1);

    emit.mockClear();
    projector.dispose();
    projector.refresh();
    expect(emit).not.toHaveBeenCalled();
  });
});
