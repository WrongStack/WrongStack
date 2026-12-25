import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import type { SessionPromptQueue } from '../src/server/session-prompt-queue.js';
import { createStreamCoalescer } from '../src/server/stream-coalescer.js';
import { createUserMessageRoute } from '../src/server/user-message-route.js';
import { hostHeaderOk, httpRequestOriginOk, verifyClient } from '../src/server/ws-auth.js';

describe('WebUI server audit regressions (F3408, F3409, F3410)', () => {
  it('rejects malformed Host/Origin authorities and non-loopback cross-port cookie Host (F3408)', () => {
    for (const badHost of [
      'evil.com@127.0.0.1:3456',
      '127.0.0.1\\@evil.com',
      '127.0.0.1:3456/evil',
      '127.0.0.1:3456?x=1',
    ]) {
      expect(hostHeaderOk({ hostHeader: badHost, wsHost: '127.0.0.1' })).toBe(false);
      expect(
        httpRequestOriginOk({
          origin: 'http://127.0.0.1:3456',
          hostHeader: badHost,
          wsHost: '127.0.0.1',
        }),
      ).toBe(false);
      expect(
        verifyClient({
          origin: 'http://127.0.0.1:3456',
          url: '/',
          hostHeader: badHost,
          wsHost: '127.0.0.1',
          expectedToken: 'tok',
        }),
      ).toBe(false);
    }

    expect(
      verifyClient({
        origin: 'http://localhost:9999',
        url: '/',
        hostHeader: 'prod.example.com',
        cookieHeader: 'ws_token=tok',
        wsHost: '0.0.0.0',
        expectedToken: 'tok',
        allowCrossPortLoopbackCookie: true,
      }),
    ).toBe(false);
    expect(
      verifyClient({
        origin: 'http://localhost:9999',
        url: '/',
        hostHeader: undefined,
        cookieHeader: 'ws_token=tok',
        wsHost: '0.0.0.0',
        expectedToken: 'tok',
        allowCrossPortLoopbackCookie: true,
      }),
    ).toBe(false);
    expect(
      verifyClient({
        origin: 'http://localhost:9999',
        url: '/',
        hostHeader: 'localhost:3456',
        cookieHeader: 'ws_token=tok',
        wsHost: '127.0.0.1',
        expectedToken: 'tok',
        allowCrossPortLoopbackCookie: true,
      }),
    ).toBe(true);
  });

  it('preserves queued: true when a busy-queued user_message is resent after reconnect (F3409)', async () => {
    const sent: Array<{ tag: string; payload: Record<string, unknown> }> = [];
    let isBusy = true;
    const makeWs = (tag: string) =>
      ({ tag, readyState: 1, send: () => {} }) as unknown as WebSocket;

    const route = createUserMessageRoute({
      ctx: {
        send: (ws, message) =>
          sent.push({
            tag: String((ws as unknown as { tag?: string }).tag ?? ''),
            payload: (message as { payload: Record<string, unknown> }).payload,
          }),
        broadcast: () => {},
      },
      accepts: () => true,
      sessionOf: (msg) => String((msg.payload as { sessionId?: string })?.sessionId ?? 's1'),
      queue: { add: async () => ({ ok: true }) } as unknown as SessionPromptQueue,
      runTurn: async ({ onSettled, onBusy }) => {
        if (isBusy) {
          if (await onBusy?.()) return;
          onSettled(false);
          return;
        }
        onSettled(true);
      },
    });

    await route(makeWs('busy1'), {
      type: 'user_message',
      payload: { sessionId: 's1', requestId: 'req-q', content: 'follow up' },
    } as never);
    await route(makeWs('busy2'), {
      type: 'user_message',
      payload: { sessionId: 's1', requestId: 'req-q', content: 'follow up' },
    } as never);

    expect(sent.find((s) => s.tag === 'busy2')?.payload).toMatchObject({
      repeated: true,
      queued: true,
    });

    isBusy = false;
    await route(makeWs('idle1'), {
      type: 'user_message',
      payload: { sessionId: 's1', requestId: 'req-i', content: 'hi' },
    } as never);
    await route(makeWs('idle2'), {
      type: 'user_message',
      payload: { sessionId: 's1', requestId: 'req-i', content: 'hi' },
    } as never);

    const idleResend = sent.find((s) => s.tag === 'idle2')?.payload;
    expect(idleResend?.['repeated']).toBe(true);
    expect(idleResend?.['queued']).toBeUndefined();
  });

  it('preserves causal order when text and thinking deltas interleave within the coalesce window (F3410)', () => {
    const events: string[] = [];
    const c = createStreamCoalescer({
      broadcast: (m) => events.push(`${m.type}:${(m.payload as { text?: string }).text}`),
      sessionPayload: (p) => ({ ...p, sessionId: String(p['sessionId'] ?? 's1') }),
    });

    c.queueTextDelta('Before ', 's1');
    c.queueThinkingDelta('Wait...', 's1');
    c.queueTextDelta('after.', 's1');
    c.flushAllStreamBuffers();

    expect(events).toEqual([
      'provider.text_delta:Before ',
      'provider.thinking_delta:Wait...',
      'provider.text_delta:after.',
    ]);
  });
});
