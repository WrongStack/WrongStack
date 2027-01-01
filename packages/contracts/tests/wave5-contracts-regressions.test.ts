import { describe, expect, it } from 'vitest';
import { ScopedEventBus } from '../src/kernel/events.js';

describe('Wave 5 contracts regressions (F1001)', () => {
  it('F1001: ScopedEventBus deduplicates duplicate (event, fn) registrations without leaking tracking entries', () => {
    const bus = new ScopedEventBus();
    const fn = () => {};
    const u1 = bus.on('tool.executed', fn);
    bus.on('tool.executed', fn);
    expect(bus.listenerCount('tool.executed')).toBe(1);
    expect(bus.scopedListenerCount).toBe(1);
    u1();
    expect(bus.listenerCount('tool.executed')).toBe(0);
    expect(bus.scopedListenerCount).toBe(0);
  });
});
