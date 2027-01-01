import { describe, expect, it } from 'vitest';
import { ScopedEventBus } from '../src/kernel/events.js';
import { clampLimit, limitValueError } from '../src/types/config/limits.js';
import { parseResetHintMs } from '../src/types/provider-errors.js';
import { projectSessionTimeline } from '../src/types/session-timeline.js';
import { projectWorktreeTimeline } from '../src/types/worktree-timeline.js';

describe('Wave 15C contracts regressions (F1260-F1264)', () => {
  it('F1260: ScopedEventBus.on() does not hijack a prior once() registration for the same callback', () => {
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
  });

  it('F1261: projectSessionTimeline does not overwrite previous user message images on shared ts', () => {
    const tl = projectSessionTimeline({
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'First' },
            { type: 'image', source: { type: 'url', url: 'https://example.com/1.png' } },
          ],
        },
        {
          role: 'user',
          content: [{ type: 'image', source: { type: 'url', url: 'https://example.com/2.png' } }],
        },
      ],
    } as never);
    expect(tl).toHaveLength(2);
  });

  it('F1262: parseResetHintMs parses ISO timestamps with whitespace before Z or offset', () => {
    const now = Date.parse('2026-07-31T20:00:00Z');
    expect(parseResetHintMs('Usage limit resets at 2026-08-01 00:00:00 +02:00', now)).toBe(
      7_200_000,
    );
    expect(parseResetHintMs('Usage limit resets at 2026-08-01 00:00:00 Z', now)).toBe(14_400_000);
  });

  it('F1263: projectWorktreeTimeline falls back to default lanes when maxLanes is NaN', () => {
    const tl = projectWorktreeTimeline([{ kind: 'allocated', at: 1000, handleId: 'wt-1' }], {
      now: 2000,
      maxLanes: Number.NaN,
    });
    expect(tl.lanes).toHaveLength(1);
  });

  it('F1264: limitValueError and clampLimit guard LIMIT_BOUNDS with Object.hasOwn', () => {
    expect(limitValueError('toString' as never, -999)).not.toBeNull();
    expect(clampLimit('toString' as never, 500)).toBeUndefined();
  });
});
