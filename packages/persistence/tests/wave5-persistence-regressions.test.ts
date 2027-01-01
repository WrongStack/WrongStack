import { describe, expect, it } from 'vitest';
import { createClientLeaseSweep } from '../src/client-lease.js';
import { mergeVersions } from '../src/record-merge.js';

describe('Wave 5 persistence regressions (F993, F1000)', () => {
  it('F993: mergeVersions uses Object.hasOwn for inherited keys and Object.defineProperty for __proto__', () => {
    const resA = mergeVersions([
      { opId: 'r', parents: [], payload: { toString: 'v0' } } as never,
      { opId: 'a', parents: ['r'], payload: {} } as never,
      { opId: 'b', parents: ['r'], payload: { toString: 'v0', x: 1 } } as never,
    ]);
    expect(resA.conflict).toBe(false);
    expect(Object.hasOwn(resA.value as object, 'toString')).toBe(false);

    const resB = mergeVersions([
      { opId: 'r', parents: [], payload: {} } as never,
      {
        opId: 'a',
        parents: ['r'],
        payload: JSON.parse('{"__proto__":{"polluted":true}}'),
      } as never,
      { opId: 'b', parents: ['r'], payload: { x: 1 } } as never,
    ]);
    expect(resB.conflict).toBe(false);
    expect(Object.hasOwn(resB.value as object, '__proto__')).toBe(true);
    expect((resB.value as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('F1000: createClientLeaseSweep handles NaN leaseMs/sweepMs safely without evicting healthy clients', () => {
    let destroyed = false;
    const client = {
      lastSeenAt: 10_000,
      socket: {
        destroy: () => {
          destroyed = true;
        },
      },
    };
    const clients = new Set([client]);
    const sweep = createClientLeaseSweep({
      clients,
      leaseMs: Number.NaN,
      sweepMs: Number.NaN,
      reason: 'stale',
      now: () => 10_000,
    });
    sweep();
    expect(destroyed).toBe(false);
    expect(clients.has(client)).toBe(true);
  });
});
