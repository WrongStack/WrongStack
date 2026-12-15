import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PollLock } from '../src/poll-lock.js';

describe('PollLock non-finite interval options', () => {
  it('falls back to the 10s heartbeat when heartbeatMs or staleMs is NaN', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-polllock-nan-'));
    const file = join(dir, 'poll.lock');
    const heartbeat = () => JSON.parse(readFileSync(file, 'utf8')).heartbeatAt;
    vi.useFakeTimers();
    const lock = new PollLock(file, { heartbeatMs: Number.NaN, staleMs: Number.NaN });
    try {
      expect(lock.tryAcquire()).toBe(true);
      const start = heartbeat();
      vi.advanceTimersByTime(9_999);
      expect(heartbeat()).toBe(start);
      vi.advanceTimersByTime(1);
      expect(heartbeat()).toBe(start + 10_000);
    } finally {
      lock.release();
      vi.useRealTimers();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
