// Kiro authentication primitives: API-key validation and AWS/header identity.

import { getKiroEndpoints, resolveApiRegion } from './endpoints.js';
import type { KiroAuthMethod, KiroCredentials, KiroLoginMethod } from './pi-compat.js';

export const SSO_OIDC_ENDPOINT = 'https://oidc.us-east-1.amazonaws.com';
export const BUILDER_ID_START_URL = 'https://view.awsapps.com/start';
export const BUILDER_ID_PROFILE_ARN =
  'arn:aws:codewhisperer:us-east-1:638616132270:profile/AAAACCCCXXXX';
export const KIRO_DESKTOP_REFRESH_URL = 'https://prod.{region}.auth.desktop.kiro.dev/refreshToken';
export const KIRO_DESKTOP_USER_AGENT = 'Kiro-Desktop/0.2.13 (darwin; arm64)';
export const SSO_SCOPES = [
  'codewhisperer:completions',
  'codewhisperer:analysis',
  'codewhisperer:conversations',
  'codewhisperer:transformations',
  'codewhisperer:taskassist',
];

export type { KiroAuthMethod, KiroCredentials, KiroLoginMethod };

export function builderIdProfileArn(startUrl: unknown): string | undefined {
  if (typeof startUrl !== 'string') return undefined;
  try {
    return new URL(startUrl).hostname === new URL(BUILDER_ID_START_URL).hostname
      ? BUILDER_ID_PROFILE_ARN
      : undefined;
  } catch {
    return undefined;
  }
}

export function kiroUserAgent(service: string, sdkVersion: string): Record<string, string> {
  return {
    'User-Agent': `aws-sdk-js/3.714.0 os/macos/24.3.0 lang/js md/nodejs/22.14.0 api/${service}/3.714.0 exec-env/kiro-cli/2.7.0 m/E`,
    'amz-sdk-invocation-id': '00000000-0000-0000-0000-000000000000',
    'amz-sdk-request': `attempt=1; max=${sdkVersion}`,
  };
}

export function isApiKey(token: string): boolean {
  return token.startsWith('ksk_');
}

export function kiroAuthHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    ...(isApiKey(token) ? { tokentype: 'API_KEY' } : {}),
  };
}

/** Validate a Kiro API key and return the profile-bearing credential. */
export async function loginKiroWithApiKey(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<KiroCredentials> {
  if (!isApiKey(apiKey)) {
    throw new Error("Invalid API key format. Kiro API keys start with 'ksk_'.");
  }
  const region = 'us-east-1';
  const response = await fetchImpl(`${getKiroEndpoints(resolveApiRegion(region)).management}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-amz-json-1.0',
      'X-Amz-Target': 'AmazonCodeWhispererService.GetProfile',
      ...kiroAuthHeaders(apiKey),
      ...kiroUserAgent('codewhispererruntime', 'F,C'),
    },
    body: '{}',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    if (response.status === 401 || response.status === 403 || /Invalid token/i.test(detail)) {
      throw new Error('API key was rejected by Kiro. Check that the key is valid and not expired.');
    }
    throw new Error(`Kiro GetProfile failed (HTTP ${response.status}).`);
  }
  const data = (await response.json()) as { profile?: { arn?: string } };
  const profileArn = data.profile?.arn;
  if (typeof profileArn !== 'string' || profileArn.length === 0) {
    throw new Error('Kiro did not return a profile for this API key.');
  }
  return {
    access: apiKey,
    refresh: '',
    expires: Date.now() + 365 * 24 * 3_600_000,
    clientId: '',
    clientSecret: '',
    region,
    authMethod: 'apikey',
    profileArn,
  };
}
