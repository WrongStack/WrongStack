import { describe, expect, it } from 'vitest';
import { externalRefreshPlaceholder } from '../src/external-credential-refresh.js';
import { resetSharedOAuthRefreshState } from '../src/oauth-refresh-coordinator.js';
import { SubscriptionOAuthProvider } from '../src/subscription-oauth.js';

describe('SubscriptionOAuthProvider external renewal 401 retry (F3125)', () => {
  it('retains refresh capability across external renewals that omit refreshToken', async () => {
    resetSharedOAuthRefreshState();
    let refreshCalls = 0;
    let fetchCalls = 0;
    const baseCred = {
      label: 'hq-kimi',
      apiKey: 'tok-0',
      createdAt: new Date().toISOString(),
      authMethod: 'oauth' as const,
      oauthStrategyId: 'kimi',
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
      source: { kind: 'hq' as const, hqId: 'hq-1', keyId: 'k-1', version: 1 },
    };
    const sseOk = () =>
      new Response(
        'event: message_start\ndata: {"type":"message_start","message":{"id":"m1","model":"kimi-k2","usage":{"input_tokens":1,"output_tokens":0}}}\n\n' +
          'event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}\n\n' +
          'event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"hi"}}\n\n' +
          'event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":1}}\n\n' +
          'event: message_stop\ndata: {}\n\n',
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );

    const provider = new SubscriptionOAuthProvider({
      id: 'kimi-for-coding',
      credential: { ...baseCred, refreshToken: externalRefreshPlaceholder(baseCred) },
      refreshFn: async (cred) => {
        refreshCalls++;
        return {
          ...cred,
          apiKey: `tok-${refreshCalls}`,
          refreshToken: undefined,
          expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        };
      },
      fetchImpl: Object.assign(
        async () => {
          fetchCalls++;
          if (fetchCalls === 2) {
            return Response.json({ error: { message: 'revoked' } }, { status: 401 });
          }
          return sseOk();
        },
        { preconnect: () => undefined },
      ),
    });

    const req = { model: 'kimi-k2', messages: [{ role: 'user' as const, content: 'hi' }] };
    await provider.complete(req, { signal: new AbortController().signal });
    await provider.complete(req, { signal: new AbortController().signal });

    expect(refreshCalls).toBe(2);
    expect(fetchCalls).toBe(3);
  });
});
