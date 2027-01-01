import { describe, expect, it } from 'vitest';
import { createFleetStatusBroadcaster } from '../src/status-broadcast.js';

describe('Wave 12B fleet regressions (F1169)', () => {
  it('F1169: createFleetStatusBroadcaster.start() is idempotent and does not duplicate listeners', () => {
    let listeners = 0;
    const broadcaster = createFleetStatusBroadcaster({
      events: {
        on: () => {
          listeners++;
          return () => {
            listeners--;
          };
        },
      } as never,
      sessionId: 's1',
      workspaceRoot: '/tmp/ws',
    } as never);
    broadcaster.start();
    const afterFirst = listeners;
    expect(afterFirst).toBeGreaterThan(0);
    broadcaster.start();
    expect(listeners).toBe(afterFirst);
    broadcaster.stop();
    expect(listeners).toBe(0);
  });
});
