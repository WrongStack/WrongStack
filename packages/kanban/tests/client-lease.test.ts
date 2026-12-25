import type * as net from 'node:net';
import { expect, it, vi } from 'vitest';
import {
  CLIENT_LEASE_MS,
  CLIENT_LEASE_SWEEP_MS,
  createClientLeaseSweep,
} from '../src/server/client-lease.js';
import type { ClientState } from '../src/server/project-server-frames.js';

function setup() {
  let clock = 1_000_000;
  const destroy = vi.fn();
  const client: ClientState = {
    socket: { destroy } as unknown as net.Socket,
    buffer: '',
    inflightRequests: 0,
    lastSeenAt: clock,
  };
  const clients = new Set([client]);
  const sweep = createClientLeaseSweep(clients, () => clock);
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
