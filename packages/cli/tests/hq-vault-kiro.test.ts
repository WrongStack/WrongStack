import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildHqVaultEnrollRequest,
  buildHqVaultFetchRequest,
  formatHqVaultEnrollmentToken,
  generateHqVaultKeyPair,
  HqVaultStore,
  openHqVaultBundle,
  verifyHqVaultEnrollResponse,
} from '@wrongstack/hq';
import { expect, it, vi } from 'vitest';
import { createHqVaultRefresher } from '../src/hq-server/routes/vault-oauth.js';

it('renews a saved regional Kiro grant on HQ without sealing its refresh secrets to the device', async () => {
  const root = await mkdtemp(join(tmpdir(), 'hq-kiro-test-'));
  try {
    const now = Date.now();
    const store = await HqVaultStore.open(root, undefined, { now: () => now });
    const profileArn = 'arn:aws:codewhisperer:eu-central-1:123456789012:profile/test';
    await store.saveSignIn(
      {
        strategyId: 'kiro-idc',
        result: {
          providerId: 'kiro',
          family: 'kiro',
          models: [],
          credential: {
            label: 'team',
            apiKey: 'fixture-old-access',
            refreshToken: 'fixture-refresh',
            expiresAt: new Date(now + 60_000).toISOString(),
            profileArn,
            kiroAuthMethod: 'idc',
            kiroRegion: 'eu-west-2',
            kiroClientId: 'fixture-client',
            kiroClientSecret: 'fixture-registration',
          },
        },
      },
      'operator',
    );
    const minted = await store.mintEnrollmentCode({}, 'operator');
    const keys = generateHqVaultKeyPair();
    const { request, code } = buildHqVaultEnrollRequest(
      keys,
      formatHqVaultEnrollmentToken(minted.codeId, minted.code),
      { hostname: 'test-device' },
    );
    const enrolled = await store.enroll(request);
    const pinned = verifyHqVaultEnrollResponse(enrolled, request, code);
    await store.setGrant('kiro', enrolled.deviceId, true, 'operator');
    const fetchImpl = vi.fn(
      async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
        expect(String(input)).toBe('https://oidc.eu-west-2.amazonaws.com/token');
        expect(JSON.parse(String(init?.body))).toEqual({
          grantType: 'refresh_token',
          refreshToken: 'fixture-refresh',
          clientId: 'fixture-client',
          clientSecret: 'fixture-registration',
        });
        return Response.json({
          accessToken: 'fixture-new-access',
          refreshToken: 'fixture-rotated',
          expiresIn: 3600,
        });
      },
    );
    const req = buildHqVaultFetchRequest(keys, { mode: 'fetch', now });
    const bundle = await store.fetch(req, { refresher: createHqVaultRefresher(fetchImpl) });
    const opened = openHqVaultBundle(bundle, keys, pinned, req)[0]?.keys[0];
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(opened?.secrets).toEqual({
      apiKey: 'fixture-new-access',
      profileArn,
      kiroRegion: 'eu-west-2',
    });
    expect(opened?.version).toBe(2);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
