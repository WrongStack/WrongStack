import { describe, expect, it } from 'vitest';
import { HqPublisher } from '../src/publisher.js';
import { HqVaultSyncScheduler } from '../src/vault/device-sync.js';

describe('HQ evidence-audit regressions (F818, F819)', () => {
  it('F818: HqVaultSyncScheduler suppresses sync and onSynced when stopped mid-poll', async () => {
    let releaseRev!: (v: { hqId: string; revision: number }) => void;
    const revGate = new Promise<{ hqId: string; revision: number }>((r) => {
      releaseRev = r;
    });
    let revEntered!: () => void;
    const entered = new Promise<void>((r) => {
      revEntered = r;
    });
    let synced = 0;
    let onSynced = 0;
    const sched = new HqVaultSyncScheduler({
      service: {
        device: async () => ({ status: 'active', hq: { hqId: 'hq1' }, syncedRevision: 1 }),
        revision: () => {
          revEntered();
          return revGate;
        },
        sync: async () => {
          synced++;
          return { added: ['a'], updated: [], removed: [] };
        },
        nextLeaseRenewal: () => undefined,
      } as never,
      onSynced: () => {
        onSynced++;
      },
    });
    const p = sched.poll();
    await entered;
    sched.stop();
    releaseRev({ hqId: 'hq1', revision: 2 });
    await p;
    expect(synced).toBe(0);
    expect(onSynced).toBe(0);
  });

  it('F819: HqPublisher does not start timers when onConnected reentrantly calls close()', () => {
    const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
    const sock = {
      readyState: 0,
      addEventListener(ev: string, fn: (...args: unknown[]) => void) {
        let s = listeners.get(ev);
        if (!s) {
          s = new Set();
          listeners.set(ev, s);
        }
        s.add(fn);
      },
      removeEventListener(ev: string, fn: (...args: unknown[]) => void) {
        listeners.get(ev)?.delete(fn);
      },
      send() {},
      close() {
        this.readyState = 3;
      },
      fire(ev: string) {
        for (const fn of [...(listeners.get(ev) ?? [])]) fn();
      },
    };
    const pub = new HqPublisher({
      url: 'ws://127.0.0.1:9999',
      token: 'tok',
      machineId: 'm1',
      project: { projectId: 'p1', projectName: 'P1', projectRoot: process.cwd() } as never,
      client: { clientId: 'c1', kind: 'cli' } as never,
      socketFactory: () => sock as never,
      onCommand: async () => ({ ok: true }),
    });
    pub.onConnected(() => pub.close());
    pub.connect();
    sock.fire('open');
    expect((pub as unknown as { heartbeatTimer?: unknown }).heartbeatTimer).toBeFalsy();
    expect((pub as unknown as { commandPollTimer?: unknown }).commandPollTimer).toBeFalsy();
  });
});
