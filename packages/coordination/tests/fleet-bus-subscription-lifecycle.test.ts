import { describe, expect, it, vi } from 'vitest';
import { FleetBus, type FleetEvent, type FleetHandler } from '../src/fleet-bus.js';

const event: FleetEvent = { subagentId: 'worker', type: 'iteration.started', ts: 0, payload: {} };
const routes = {
  subscribe: (bus: FleetBus, handler: FleetHandler) => bus.subscribe(event.subagentId, handler),
  filter: (bus: FleetBus, handler: FleetHandler) => bus.filter(event.type, handler),
};

describe.each(Object.entries(routes))('FleetBus.%s', (_route, register) => {
  it('removes only the disposed handler when another handler shares the key', () => {
    const bus = new FleetBus();
    const disposed = vi.fn();
    const active = vi.fn();
    const off = register(bus, disposed);
    register(bus, active);
    off();
    bus.emit(event);
    expect(disposed).not.toHaveBeenCalled();
    expect(active).toHaveBeenCalledExactlyOnceWith(event);
  });

  it.each(['dispose', 'clear'] as const)(
    'preserves a replacement after %s and stale cleanup',
    (reset) => {
      const bus = new FleetBus();
      const retired = vi.fn();
      const active = vi.fn();
      const staleOff = register(bus, retired);
      if (reset === 'clear') bus.clear();
      else staleOff();
      const offActive = register(bus, active);

      bus.emit(event);
      expect(retired).not.toHaveBeenCalled();
      expect(active).toHaveBeenCalledExactlyOnceWith(event);
      staleOff();
      bus.emit(event);
      expect(active).toHaveBeenCalledTimes(2);
      offActive();
      bus.emit(event);
      expect(active).toHaveBeenCalledTimes(2);
    },
  );
});
