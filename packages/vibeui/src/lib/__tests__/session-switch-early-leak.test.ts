import { describe, expect, it } from 'vitest';
import { SessionSwitch } from '../session-switch.js';

describe('SessionSwitch early-frame isolation (F841)', () => {
  it('clears deferred session.damaged frames when a new begin() supersedes a pending switch', () => {
    const sw = new SessionSwitch<{ type: string; sessionId: string }>();
    sw.begin('s1', 1000, () => {});
    expect(sw.defers('session.damaged', 's1', { type: 'session.damaged', sessionId: 's1' })).toBe(
      true,
    );
    sw.begin('s2', 1000, () => {});
    expect(sw.settle()).toEqual([]);
  });
});
