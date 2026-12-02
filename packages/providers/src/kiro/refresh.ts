import { kiroOidcEndpoint, normalizeRegion } from './endpoints.js';
import { kiroUserAgent } from './oauth.js';
import type { KiroCredentials } from './pi-compat.js';

/** Refresh only an explicitly registered IDC or Builder ID account. */
export async function refreshKiroGrant(
  grant: {
    refreshToken: string;
    region?: string | undefined;
    clientId?: string | undefined;
    clientSecret?: string | undefined;
  },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<KiroCredentials> {
  const { refreshToken, clientId, clientSecret } = grant;
  const region = normalizeRegion(grant.region);
  if (!region || !refreshToken || !clientId || !clientSecret) {
    throw new Error('Kiro sign-in is missing its SSO registration; sign in again.');
  }
  const timeout = AbortSignal.timeout(15_000);
  const response = await fetchImpl(`${kiroOidcEndpoint(region)}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...kiroUserAgent('ssooidc', 'E') },
    body: JSON.stringify({ clientId, clientSecret, refreshToken, grantType: 'refresh_token' }),
    redirect: 'error',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!response.ok) throw new Error(`Kiro token refresh failed (HTTP ${response.status}).`);
  const {
    accessToken,
    refreshToken: rotated,
    expiresIn,
  } = (await response.json()) as {
    accessToken?: unknown;
    refreshToken?: unknown;
    expiresIn?: unknown;
  };
  if (typeof accessToken !== 'string' || !accessToken) {
    throw new Error('Kiro token refresh returned no access token.');
  }
  const lifetime =
    typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 3600;
  return {
    access: accessToken,
    refresh: typeof rotated === 'string' && rotated ? rotated : refreshToken,
    expires: Date.now() + lifetime * 1000,
    clientId,
    clientSecret,
    region,
    authMethod: 'idc',
  };
}
