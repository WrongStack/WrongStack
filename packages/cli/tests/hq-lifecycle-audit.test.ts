import * as os from 'node:os';
import * as path from 'node:path';
import { applyProxyConfig } from '@wrongstack/core/wiring/proxy-rewrite';
import { describe, expect, it } from 'vitest';
import { LoginAttemptStore } from '../src/hq-server/login-attempt-store.js';
import { MailboxGatewayManager } from '../src/hq-server/mailbox-gateway-manager.js';
import { startProxyProbe, stopProxyProbe } from '../src/wiring/proxy-probe.js';

describe('cli lifecycle and security lockout audit (F106, F108, F110)', () => {
  it('stale proxy probe stop() does not clobber a newer activeRunner', () => {
    let r2Cleared = false;
    const fakeTimer1 = { id: 1 } as any;
    const fakeTimer2 = { id: 2 } as any;
    let seq = 0;

    const r1 = startProxyProbe({
      fetchImpl: async () => new Response('ok', { status: 200 }),
      setIntervalImpl: () => (++seq === 1 ? fakeTimer1 : fakeTimer2),
      clearIntervalImpl: (t) => {
        if (t === fakeTimer2) r2Cleared = true;
      },
    });
    r1.stop();

    const r2 = startProxyProbe({
      fetchImpl: async () => new Response('ok', { status: 200 }),
      setIntervalImpl: () => fakeTimer2,
      clearIntervalImpl: (t) => {
        if (t === fakeTimer2) r2Cleared = true;
      },
    });
    r1.stop();
    stopProxyProbe();
    expect(r2Cleared).toBe(true);
    r2.stop();
  });

  it('LoginAttemptStore sanitizes NaN maxBackoffMs so lockout still applies', () => {
    const store = new LoginAttemptStore(path.join(os.tmpdir(), 'ws-f108-vitest'), {
      debounceMs: Number.NaN,
      retentionMs: Number.NaN,
    });
    store.recordFailure('1.2.3.4', 'secret', Number.NaN);
    const status = store.checkBlocked('1.2.3.4', 'secret');
    store.clearOnSuccess('1.2.3.4', 'secret');
    expect(status.blocked).toBe(true);
    expect(status.retryAfter).toBeGreaterThan(0);
  });

  it('MailboxGatewayManager.close() closes mailboxes and clears maps', () => {
    const mgr = new MailboxGatewayManager({} as any);
    let routerClosed = false;
    let mailboxClosed = false;
    (mgr as any).mailboxGateways.set('/proj', {
      router: {
        close: () => {
          routerClosed = true;
        },
      },
      mailbox: {
        close: () => {
          mailboxClosed = true;
        },
      },
    });
    (mgr as any).mailboxGatewayLastUsed.set('/proj', Date.now());
    mgr.close();
    expect(routerClosed).toBe(true);
    expect(mailboxClosed).toBe(true);
    expect((mgr as any).mailboxGateways.size).toBe(0);
    expect((mgr as any).mailboxGatewayLastUsed.size).toBe(0);
  });

  it('stopped proxy probe ignores subsequent poke() calls (F132)', async () => {
    applyProxyConfig({ enabled: true, url: 'http://127.0.0.1:9999', active: false });
    let fetches = 0;
    const r = startProxyProbe({
      fetchImpl: async () => {
        fetches += 1;
        return new Response('ok', { status: 200 });
      },
      setIntervalImpl: () => ({}) as any,
      clearIntervalImpl: () => {},
    });
    r.stop();
    fetches = 0;
    const ok = await r.poke();
    applyProxyConfig({ enabled: false, url: '', active: false });
    expect(ok).toBe(false);
    expect(fetches).toBe(0);
  });
});
