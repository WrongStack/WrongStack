/**
 * Renew a stored OAuth account with its own refresh token, whichever sign-in
 * made it. See {@link renewStoredOAuthCredential}.
 */
import type { ProviderApiKey } from '@wrongstack/contracts/types';
import { refreshCopilotToken } from '../github-copilot-token.js';
import { refreshKiroGrant } from '../kiro/transport.js';
import { extractAccountId } from '../openai-codex-account.js';
import { refreshChatGPTDirect } from './chatgpt-direct.js';
import { refreshCodexTokens } from './codex-protocol.js';
import { refreshDeviceSubscription } from './subscription-flows.js';

/** Sign-ins {@link renewStoredOAuthCredential} can renew. */
export const RENEWABLE_SIGN_INS: ReadonlySet<string> = new Set([
  'chatgpt',
  'copilot',
  'xai',
  'kimi',
  'meta',
  'chatgpt-api',
  'kiro',
  'kiro-builder-id',
  'kiro-idc',
  'kiro-google',
  'kiro-github',
  'kiro-cached',
  // OpenRouter's sign-in yields a plain key without an expiry: nothing to renew.
  'openrouter',
]);

async function renewKiro(
  credential: ProviderApiKey,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch },
): Promise<ProviderApiKey> {
  const refreshToken = credential.refreshToken;
  if (!refreshToken) throw new Error('Kiro account has no refresh token.');
  const method = credential.kiroAuthMethod ?? 'idc';
  const parts = refreshToken.split('|');
  const refreshed = await refreshKiroGrant(
    {
      refreshToken: parts[0] ?? refreshToken,
      authMethod: method,
      region: credential.kiroRegion ?? 'us-east-1',
      clientId: credential.kiroClientId,
      clientSecret: credential.kiroClientSecret,
      tokenEndpoint: credential.kiroTokenEndpoint,
    },
    opts.signal ?? new AbortController().signal,
    opts.fetchImpl,
  );
  return {
    ...credential,
    apiKey: refreshed.access,
    refreshToken: refreshed.refresh,
    expiresAt: new Date(refreshed.expires).toISOString(),
    profileArn: refreshed.profileArn ?? credential.profileArn,
    kiroRegion: refreshed.region,
    kiroAuthMethod: refreshed.authMethod,
    kiroStartUrl: refreshed.startUrl ?? credential.kiroStartUrl,
    kiroIsEnterprise: refreshed.isEnterprise ?? credential.kiroIsEnterprise,
    kiroClientId: refreshed.clientId || credential.kiroClientId,
    kiroClientSecret: refreshed.clientSecret || credential.kiroClientSecret,
  };
}

export async function renewStoredOAuthCredential(
  credential: ProviderApiKey,
  signIn: string,
  opts: { signal?: AbortSignal; fetchImpl?: typeof fetch } = {},
): Promise<ProviderApiKey | undefined> {
  const refreshToken = credential.refreshToken;
  if (!refreshToken) return undefined;
  switch (signIn) {
    case 'chatgpt': {
      const tokens = await refreshCodexTokens(refreshToken, opts.signal);
      return {
        ...credential,
        apiKey: tokens.access,
        refreshToken: tokens.refresh,
        expiresAt: new Date(tokens.expires).toISOString(),
        accountId: extractAccountId(tokens.access) ?? credential.accountId,
        ...(tokens.idToken ? { idToken: tokens.idToken } : {}),
      };
    }
    case 'copilot': {
      // The GitHub token does not rotate; it mints a short-lived Copilot token.
      const copilot = await refreshCopilotToken(refreshToken, opts.signal);
      return {
        ...credential,
        apiKey: copilot.token,
        expiresAt: new Date(copilot.expires).toISOString(),
      };
    }
    case 'xai':
    case 'kimi':
    case 'meta':
      return refreshDeviceSubscription(
        { ...credential, oauthStrategyId: signIn },
        opts.fetchImpl,
        opts.signal,
      );
    case 'chatgpt-api':
      return refreshChatGPTDirect(
        { ...credential, oauthStrategyId: signIn },
        opts.fetchImpl,
        opts.signal,
      );
    case 'kiro':
    case 'kiro-builder-id':
    case 'kiro-idc':
    case 'kiro-google':
    case 'kiro-github':
    case 'kiro-cached':
      return renewKiro(credential, opts);
    default:
      return undefined;
  }
}
