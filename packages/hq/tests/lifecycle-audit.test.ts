import { describe, expect, it } from 'vitest';
import { HqAlertEngine } from '../src/alerts.js';
import { HqPendingRequestWatch } from '../src/notify-watchers.js';
import { HqPublisher } from '../src/publisher.js';

describe('hq lifecycle and ownership audit (F96, F98, F99)', () => {
  it('HqPendingRequestWatch ignores observe() after close()', async () => {
    let emitted = 0;
    const watch = new HqPendingRequestWatch({
      delayMs: () => 5,
      stillConnected: () => true,
      emit: () => {
        emitted += 1;
      },
    });
    watch.close();
    watch.observe(
      { type: 'approval.requested', clientId: 'c1', payload: { toolUseId: 't1' } } as any,
      { hostname: 'h', projectName: 'p' },
    );
    await new Promise((r) => setTimeout(r, 25));
    expect(watch.size()).toBe(0);
    expect(emitted).toBe(0);
  });

  it('HqAlertEngine stale disposer does not cancel a newer periodic timer', () => {
    const engine = new HqAlertEngine({ onAlert: () => {} });
    const d1 = engine.startPeriodic(() => null, {}, 10_000);
    d1();
    const d2 = engine.startPeriodic(() => null, {}, Number.NaN);
    d1();
    expect((engine as any).timer).not.toBeNull();
    d2();
    expect((engine as any).timer).toBeNull();
  });

  it('HqPublisher does not enqueue frames after close()', () => {
    const pub = new HqPublisher({
      url: 'ws://127.0.0.1:1',
      client: { clientId: 'c1', kind: 'cli', startedAt: new Date().toISOString() } as any,
      project: { projectId: 'p1', projectName: 'p', projectRoot: '/' } as any,
      reconnect: false,
      socketFactory: () =>
        ({
          readyState: 3,
          send() {},
          close() {},
          addEventListener() {},
          removeEventListener() {},
        }) as any,
    });
    pub.close();
    pub.publishEvent({ type: 'client.heartbeat', payload: {} });
    expect(pub.getQueueStats().entries).toBe(0);
  });
});
