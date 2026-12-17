import { describe, expect, it, vi } from 'vitest';
import {
  LeaderAutoWakeController,
  type LeaderWakePort,
} from '../src/delegation/leader-auto-wake.js';
import { LeaderDeliveryHub } from '../src/delegation/leader-delivery-hub.js';

function port(state: Partial<Record<'idle' | 'queued' | 'confirm' | 'open', boolean>> = {}) {
  const s = { idle: true, queued: false, confirm: false, open: true, ...state };
  const startWakeTurn = vi.fn(async () => {});
  const value: LeaderWakePort = {
    isIdle: () => s.idle,
    hasPendingUserInput: () => s.queued,
    isConfirmPending: () => s.confirm,
    isOpen: () => s.open,
    isDisplayed: () => s.open,
    startWakeTurn,
  };
  return { value, startWakeTurn, s };
}

function controller() {
  return new LeaderAutoWakeController({ hub: new LeaderDeliveryHub() });
}

describe('LeaderAutoWakeController.startHostTurn', () => {
  it('starts a turn with the given prompt when the run is idle', async () => {
    const c = controller();
    const p = port();
    c.attachPort(p.value);
    expect(c.startHostTurn('s1', 'read your inbox')).toBe('started');
    expect(p.startWakeTurn).toHaveBeenCalledWith('s1', 'read your inbox');
  });

  it('never starts over a pending approval, and says so', () => {
    const c = controller();
    const p = port({ confirm: true, idle: false });
    c.attachPort(p.value);
    expect(c.startHostTurn('s1', 'x')).toBe('approval_pending');
    expect(p.startWakeTurn).not.toHaveBeenCalled();
  });

  it('reports busy during a run or with queued input', () => {
    const c = controller();
    const running = port({ idle: false });
    c.attachPort(running.value);
    expect(c.startHostTurn('s1', 'x')).toBe('busy');
    const queued = port({ queued: true });
    c.attachPort(queued.value);
    expect(c.startHostTurn('s1', 'x')).toBe('busy');
    expect(queued.startWakeTurn).not.toHaveBeenCalled();
  });

  it('reports busy for a second request while the first is starting', async () => {
    const c = controller();
    let release: () => void = () => {};
    const p = port();
    p.startWakeTurn.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    c.attachPort(p.value);
    expect(c.startHostTurn('s1', 'x')).toBe('started');
    expect(c.startHostTurn('s1', 'x')).toBe('busy');
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(c.startHostTurn('s1', 'x')).toBe('started');
  });

  it('is unavailable without a surface or after dispose', () => {
    const c = controller();
    expect(c.startHostTurn('s1', 'x')).toBe('unavailable');
    c.attachPort(port({ open: false }).value);
    expect(c.startHostTurn('s1', 'x')).toBe('unavailable');
    c.dispose();
    expect(c.startHostTurn('s1', 'x')).toBe('unavailable');
  });
});
