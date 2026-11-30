import { describe, expect, it } from 'vitest';
import { sweepHqBrowserSessions } from '../src/hq-server/sweeps.js';
import type { HqSessionEntry } from '../src/hq-server/types.js';

describe('sweepHqBrowserSessions session-socket cleanup', () => {
  it('closes the bound browser socket when a session is removed for idle timeout', () => {
    const now = Date.now();
    const idle: HqSessionEntry = {
      createdAt: now - 60 * 60_000,
      kind: 'password',
      lastSeenAt: now - 31 * 60_000,
    };
    const maxAge: HqSessionEntry = {
      createdAt: now - 8 * 24 * 60 * 60_000,
      kind: 'password',
      lastSeenAt: now,
    };
    const fresh: HqSessionEntry = {
      createdAt: now - 1000,
      kind: 'password',
      lastSeenAt: now,
    };
    const sessions = new Map([
      ['idle', idle],
      ['max-age', maxAge],
      ['fresh', fresh],
    ]);
    const closed: Array<{ id: string; reason: string }> = [];
    const socketCredentials = {
      closeSessionSockets(id: string, reason: string) {
        closed.push({ id, reason });
      },
    };

    sweepHqBrowserSessions(sessions, new Map() as never, socketCredentials);

    // Controls: the existing max-age path closes its socket, and a live
    // session is neither removed nor disconnected.
    expect(closed).toContainEqual({ id: 'max-age', reason: 'Browser session expired' });
    expect(sessions.has('fresh')).toBe(true);
    expect(closed).not.toContainEqual({ id: 'fresh', reason: 'Browser session expired' });

    // The idle session is deleted, so the socket still bound to it must be
    // closed too; otherwise it remains in the browser set with live authority.
    expect(sessions.has('idle')).toBe(false);
    expect(closed).toContainEqual({ id: 'idle', reason: 'Browser session expired' });
  });
});
