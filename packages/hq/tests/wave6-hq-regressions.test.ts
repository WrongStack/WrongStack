import { describe, expect, it } from 'vitest';
import { verifyHqPassword } from '../src/auth-passwords.js';
import { HqCommandAuditLog } from '../src/commands.js';
import { parseHqFrame } from '../src/protocol/core.js';
import { CommandTracker } from '../src/publisher-command-tracker.js';

describe('Wave 6 HQ regressions (F1030, F1033, F1034, F1035)', () => {
  it('F1030: verifyHqPassword rejects N=1 scrypt hashes cleanly as false', async () => {
    const hash =
      'scrypt$N=1,r=8,p=1$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
    await expect(verifyHqPassword('pw', hash)).resolves.toBe(false);
  });

  it('F1033: CommandTracker falls back on fractional (0, 1) maxTrackedCommands', () => {
    const tracker = new CommandTracker(0.5);
    tracker.remember('c1', { commandId: 'c1', status: 'accepted' } as never);
    expect(tracker.get('c1')).toBeDefined();
  });

  it('F1034: parseHqFrame rejects negative and fractional client.event_poll limits', () => {
    expect(
      parseHqFrame(
        JSON.stringify({
          type: 'client.event_poll',
          clientId: 'c1',
          projectId: 'p1',
          afterSeq: 0,
          limit: -5,
        }),
      ).ok,
    ).toBe(false);
    expect(
      parseHqFrame(
        JSON.stringify({
          type: 'client.event_poll',
          clientId: 'c1',
          projectId: 'p1',
          afterSeq: 0,
          limit: 1.5,
        }),
      ).ok,
    ).toBe(false);
  });

  it('F1035: HqCommandAuditLog falls back on negative or NaN max', () => {
    const log = new HqCommandAuditLog(-5);
    log.record({ commandId: 'a' } as never);
    expect(log.recent()).toHaveLength(1);
  });
});
