import { describe, expect, it } from 'vitest';
import { HqAlertEngine } from '../src/alerts.js';
import { mintHqToken } from '../src/auth-store.js';
import { HqPendingRequestWatch } from '../src/notify-watchers.js';
import { scrubAndTruncateHqPreview } from '../src/redaction.js';
import { HqVaultSyncScheduler } from '../src/vault/device-sync.js';
import { HqVaultUploads } from '../src/vault/store-uploads.js';

describe('Wave 13A hq regressions (F1201-F1206)', () => {
  it('F1201: scrubAndTruncateHqPreview clamps negative and NaN maxLength', () => {
    expect(scrubAndTruncateHqPreview('hello world', -1)).toBe('…[truncated:11]');
    expect(scrubAndTruncateHqPreview('hello world', Number.NaN)).toBe('hello world');
  });

  it('F1202: HqAlertEngine.snooze rejects non-finite now instead of poisoning snoozes', () => {
    const engine = new HqAlertEngine({ onAlert: () => {} });
    expect(() => engine.snooze('fleet-failure-spike', 2_000, Number.NaN)).toThrow();
    expect(engine.isSnoozed('fleet-failure-spike', Date.now())).toBe(false);
  });

  it('F1203: mintHqToken does not throw RangeError on out-of-range ttlMs or NaN now', () => {
    const t1 = mintHqToken({ ttlMs: 1e16, now: 1_700_000_000_000 });
    expect(t1.expiresAt).toBeUndefined();
    const t2 = mintHqToken({ now: Number.NaN });
    expect(Number.isFinite(Date.parse(t2.createdAt))).toBe(true);
  });

  it('F1204: HqPendingRequestWatch clamps delayMs above 32-bit timer max', async () => {
    let emitted = 0;
    const watch = new HqPendingRequestWatch({
      delayMs: () => 2_147_483_648,
      stillConnected: () => true,
      emit: () => {
        emitted++;
      },
    });
    watch.observe(
      {
        clientId: 'c1',
        type: 'approval.requested',
        payload: { toolUseId: 't1', toolName: 'bash' },
      } as never,
      { hostname: 'h1', projectName: 'p1' },
    );
    await new Promise((r) => setTimeout(r, 25));
    watch.close();
    expect(emitted).toBe(0);
  });

  it('F1205: HqVaultUploads.list skips uploads with unparseable expiresAt', () => {
    let reachedOpen = false;
    const uploads = new HqVaultUploads({
      master: () => {},
      now: () => Date.parse('2025-01-01T00:00:00.000Z'),
      identity: () => {
        reachedOpen = true;
        throw new Error('should not open');
      },
      file: () => ({
        uploads: [
          {
            id: 'u1',
            deviceId: 'd1',
            receivedAt: '2025-01-01T00:00:00.000Z',
            expiresAt: 'invalid-date',
          },
        ],
        devices: [],
        profiles: [],
      }),
    } as never);
    expect(uploads.list()).toEqual([]);
    expect(reachedOpen).toBe(false);
  });

  it('F1206: HqVaultSyncScheduler.scheduleLeases ignores NaN and clamps > 2^31-1 delays', async () => {
    let renewed = 0;
    const scheduler = new HqVaultSyncScheduler({ service: {} as never } as never);
    (scheduler as unknown as { renewLeases: () => Promise<void> }).renewLeases = async () => {
      renewed++;
    };
    const sched = scheduler as unknown as { scheduleLeases: (t: number | undefined) => void };
    sched.scheduleLeases(Number.NaN);
    sched.scheduleLeases(Date.now() + 2_147_483_648);
    await new Promise((r) => setTimeout(r, 25));
    scheduler.stop();
    expect(renewed).toBe(0);
  });
});
