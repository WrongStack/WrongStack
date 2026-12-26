import { expect, it, vi } from 'vitest';
import { createClientLeaseSweep } from '../src/client-lease.js';

const CLIENT_LEASE_MS = 45_000;
const CLIENT_LEASE_SWEEP_MS = 15_000;

function setup(leaseMs = CLIENT_LEASE_MS, sweepMs = CLIENT_LEASE_SWEEP_MS) {
  let clock = 1_000_000;
  const destroy = vi.fn();
  const client = { socket: { destroy }, lastSeenAt: clock };
  const clients = new Set([client]);
  const sweep = createClientLeaseSweep({
    clients,
    leaseMs,
    sweepMs,
    reason: 'lease expired',
    now: () => clock,
  });
  const sweepAfter = (ms: number) => {
    clock += ms;
    sweep();
  };
  return { client, clients, destroy, sweepAfter, now: () => clock };
}

it('drops a client that stays silent while the daemon runs', () => {
  const { clients, destroy, sweepAfter } = setup();
  for (let t = 0; t < CLIENT_LEASE_MS; t += CLIENT_LEASE_SWEEP_MS) {
    sweepAfter(CLIENT_LEASE_SWEEP_MS);
  }
  expect(clients.size).toBe(1);
  sweepAfter(CLIENT_LEASE_SWEEP_MS);
  expect(clients.size).toBe(0);
  expect(destroy).toHaveBeenCalledOnce();
});

// Every morning all sessions lost their Kanban connection at once: the first
// sweep after a wake-up counted the night as silence.
it('keeps a client across a sleep, and drops it if it stays silent afterwards', () => {
  const { clients, destroy, sweepAfter } = setup();
  sweepAfter(8 * 3_600_000);
  expect(destroy).not.toHaveBeenCalled();
  expect(clients.size).toBe(1);

  for (let t = 0; t <= CLIENT_LEASE_MS; t += CLIENT_LEASE_SWEEP_MS) {
    sweepAfter(CLIENT_LEASE_SWEEP_MS);
  }
  expect(clients.size).toBe(0);
});

it('keeps a client whose pings arrive', () => {
  const { client, clients, sweepAfter, now } = setup();
  for (let i = 0; i < 10; i++) {
    client.lastSeenAt = now();
    sweepAfter(CLIENT_LEASE_SWEEP_MS);
  }
  expect(clients.size).toBe(1);
});

it('does not take a short delay of a fast sweep for a sleep', () => {
  const { destroy, sweepAfter } = setup(300, 100);
  sweepAfter(900);
  expect(destroy).toHaveBeenCalledOnce();
});
