import { hostname, uptime } from 'node:os';
import { describe, expect, it } from 'vitest';
import { isRunOrphaned } from '../src/run-owner.js';

const HOUR = 3_600_000;
const bootedAt = Date.now() - uptime() * 1000;
/** A process that is alive for sure: this one. */
const alive = { pid: process.pid, host: hostname() };

describe('isRunOrphaned', () => {
  it('takes a board written before this machine started for a crashed run, even when its pid is in use again', () => {
    expect(isRunOrphaned({ owner: alive, updatedAt: bootedAt - HOUR })).toBe(true);
  });

  it('keeps a silent run of this boot alive', () => {
    expect(isRunOrphaned({ owner: alive, updatedAt: bootedAt + 1000 })).toBe(false);
    expect(isRunOrphaned({ owner: alive })).toBe(false);
  });

  it('proves nothing about another machine or a board without an owner', () => {
    const updatedAt = bootedAt - HOUR;
    expect(isRunOrphaned({ owner: { ...alive, host: 'another-machine' }, updatedAt })).toBe(false);
    expect(isRunOrphaned({ updatedAt })).toBe(false);
  });
});
