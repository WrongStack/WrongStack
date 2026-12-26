import { describe, expect, it } from 'vitest';
import { ScopedEventBus } from '../src/kernel/events.js';
import { ERROR_CODES, hasModifiedPaths, WrongStackError } from '../src/types/errors.js';
import { topologicalSort } from '../src/types/task-graph.js';
import { worktreeTimelineTicks } from '../src/types/worktree-timeline.js';

describe('contracts edge cases', () => {
  it('keeps once() tracking intact when disposing an on() subscription with the same fn', () => {
    const scope = new ScopedEventBus();
    let fires = 0;
    const fn = () => {
      fires++;
    };
    scope.once('run.started' as never, fn);
    const offOn = scope.on('run.started' as never, fn);
    offOn();
    expect(scope.scopedListenerCount).toBe(1);
    scope.emit('run.started' as never, {} as never);
    expect(fires).toBe(1);
    expect(scope.scopedListenerCount).toBe(0);
  });

  it('handles null-prototype context values in WrongStackError.describe()', () => {
    const err = new WrongStackError({
      message: 'boom',
      code: ERROR_CODES.UNKNOWN,
      subsystem: 'general',
      context: { raw: Object.create(null) },
    });
    expect(() => err.describe()).not.toThrow();
  });

  it('rejects plain objects and empty arrays in hasModifiedPaths()', () => {
    expect(hasModifiedPaths({ modifiedPaths: [] })).toBe(false);
    expect(hasModifiedPaths({ modifiedPaths: ['a.ts'] })).toBe(false);
    const err = Object.assign(new Error('partial'), { modifiedPaths: ['a.ts'] });
    expect(hasModifiedPaths(err)).toBe(true);
  });

  it('includes disconnected nodes in topologicalSort()', () => {
    const nodes = new Map([
      [
        'a',
        {
          id: 'a',
          title: 'A',
          description: '',
          type: 'feature',
          priority: 'medium',
          status: 'pending',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
      [
        'b',
        {
          id: 'b',
          title: 'B',
          description: '',
          type: 'feature',
          priority: 'medium',
          status: 'pending',
          createdAt: 0,
          updatedAt: 0,
        },
      ],
    ]);
    const order = topologicalSort({
      id: 'g',
      specId: 's',
      title: 'G',
      nodes,
      edges: [],
      rootNodes: ['a'],
      createdAt: 0,
      updatedAt: 0,
    } as never);
    expect(order).toContain('a');
    expect(order).toContain('b');
  });

  it('returns at least one tick for non-zero intervals inside a single 1s bucket', () => {
    expect(worktreeTimelineTicks(100, 600, 5)).toEqual([100]);
  });
});
