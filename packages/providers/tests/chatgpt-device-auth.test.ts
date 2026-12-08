import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBuiltinProviderAuthRegistry } from '../src/oauth/builtin-strategies.js';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('ChatGPT device-code sign-in', () => {
  it('uses the Codex provider and exchanges the approved code with the device redirect', async () => {
    vi.useFakeTimers();
    const account = Buffer.from(
      JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct-test' } }),
    ).toString('base64url');
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ device_auth_id: 'device-id', user_code: 'TEST-CODE', interval: '1' }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(
        Response.json({ authorization_code: 'approved', code_verifier: 'verifier' }),
      )
      .mockResolvedValueOnce(
        Response.json({ access_token: `header.${account}.signature`, refresh_token: 'refresh' }),
      )
      .mockResolvedValueOnce(Response.json({ models: [{ slug: 'account-model' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const registry = createBuiltinProviderAuthRegistry();
    expect(registry.get('chatgpt')?.interactionTypes).toEqual(['browser']);
    expect(registry.get('codex-device')?.interactionTypes).toEqual(['device_code']);

    const session = await registry.begin('codex-device');
    expect(session.interaction).toEqual({
      type: 'device_code',
      userCode: 'TEST-CODE',
      verificationUri: 'https://auth.openai.com/codex/device',
    });
    const result = session.waitForCompletion();
    await vi.advanceTimersByTimeAsync(2000);
    await expect(result).resolves.toMatchObject({
      providerId: 'openai-codex',
      models: ['account-model'],
      credential: { accountId: 'acct-test', authMethod: 'oauth', refreshToken: 'refresh' },
    });
    const exchange = new URLSearchParams(fetchMock.mock.calls[3]?.[1].body);
    expect(exchange.get('redirect_uri')).toBe('https://auth.openai.com/deviceauth/callback');
    expect(exchange.get('code_verifier')).toBe('verifier');
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      '/api/accounts/deviceauth/usercode',
      '/api/accounts/deviceauth/token',
      '/api/accounts/deviceauth/token',
      '/oauth/token',
      '/backend-api/codex/models',
    ]);
  });

  it('stops polling when the session is cancelled', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ device_auth_id: 'device-id', usercode: 'TEST-CODE', interval: '5' }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const session = await createBuiltinProviderAuthRegistry().begin('chatgpt-device');
    const completion = expect(session.waitForCompletion()).rejects.toMatchObject({
      name: 'AbortError',
    });
    session.close();
    await vi.advanceTimersByTimeAsync(6_000);
    await completion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('ends an expired sign-in without polling after the deadline', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ device_auth_id: 'device-id', user_code: 'TEST-CODE', interval: '900' }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const session = await createBuiltinProviderAuthRegistry().begin('chatgpt-device');
    const completion = expect(session.waitForCompletion()).rejects.toThrow('device code expired');
    await vi.advanceTimersByTimeAsync(15 * 60_000);
    await completion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
