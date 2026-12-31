import { describe, expect, it } from 'vitest';
import { EventBus, ScopedEventBus } from '../events.js';

for (const Bus of [EventBus, ScopedEventBus]) {
  describe(`${Bus.name}.once`, () => {
    it('fires only for the first dispatch to reach it, even across nested snapshots', () => {
      const bus = new Bus();
      const regular: string[] = [];
      const once: string[] = [];
      bus.on('session.started', ({ id }) => {
        regular.push(id);
        if (id === 'outer') bus.emit('session.started', { id: 'inner' });
      });
      bus.once('session.started', ({ id }) => {
        once.push(id);
      });

      bus.emit('session.started', { id: 'outer' });
      bus.emit('session.started', { id: 'later' });

      expect(regular).toEqual(['outer', 'inner', 'later']);
      expect(once).toEqual(['inner']);
      expect(bus.listenerCount('session.started')).toBe(1);
      if (bus instanceof ScopedEventBus) expect(bus.scopedListenerCount).toBe(1);
    });

    it('still delivers an unfired listener removed during the current snapshot', () => {
      const bus = new Bus();
      const once: string[] = [];
      bus.on('session.started', () => unsubscribe());
      const unsubscribe = bus.once('session.started', ({ id }) => {
        once.push(id);
      });

      bus.emit('session.started', { id: 'first' });
      bus.emit('session.started', { id: 'later' });

      expect(once).toEqual(['first']);
    });
  });
}
