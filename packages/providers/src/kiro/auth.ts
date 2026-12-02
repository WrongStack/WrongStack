// Kiro sign-in strategies for WrongStack.
//
// Kiro supports several credential families that share one runtime:
//   - ksk_ API keys (validated against the management GetProfile RPC)
//   - AWS Builder ID and IAM Identity Center (AWS SSO OIDC device code)
//   - Google / GitHub social login (delegated to kiro-cli)
//   - enterprise external OIDC IdP (established by kiro-cli)
//   - an existing kiro-cli or Kiro IDE login on this machine
//
// Every path returns the same ProviderAuthOutcome shape. The runtime chooses
// the refresh protocol from the credential metadata, never from the provider
// id, so a profile can mix Kiro accounts.

import { execFileSync } from 'node:child_process';
import { buildChildEnv, toErrorMessage } from '@wrongstack/core/utils';
import type {
  ProviderApiKey,
  ProviderAuthOutcome,
  ProviderAuthSession,
  ProviderAuthStrategy,
} from '@wrongstack/contracts/types';
import { getKiroCliCredentials, getKiroCliCredentialsAllowExpired, getKiroCliSocialToken, getKiroCliSocialTokenAllowExpired } from './kiro-cli.js';
import { getKiroIdeCredentials, getKiroIdeCredentialsAllowExpired } from './kiro-ide.js';
import { KIRO_MODEL_IDS, updateKiroModelsCache } from './models.js';
import { resolveApiRegion } from './endpoints.js';
import {
  BUILDER_ID_START_URL,
  builderIdProfileArn,
  isApiKey,
  kiroUserAgent,
  loginKiroWithApiKey,
  SSO_SCOPES,
  type KiroCredentials,
} from './oauth.js';
import { refreshKiroGrant } from './transport.js';

const PROVIDER_ID = 'kiro';
const FAMILY = 'kiro';
const DEFAULT_REGION = 'us-east-1';
const OIDC_HEADERS = {
  'Content-Type': 'application/json',
  ...kiroUserAgent('ssooidc', 'E'),
};
const IDC_PROBE_REGIONS = [
  'us-east-1',
  'eu-west-1',
  'eu-central-1',
  'us-east-2',
  'eu-west-2',
  'eu-west-3',
  'eu-north-1',
  'sa-east-1',
  'ap-southeast-1',
  'ap-northeast-1',
  'ap-northeast-2',
  'us-west-2',
];

interface DeviceAuth {
  verificationUri: string;
  verificationUriComplete: string;
  userCode: string;
  deviceCode: string;
  interval: number;
  expiresIn: number;
}

function nowIso(): string {
  return new Date().toISOString();
}

function credentialFromKiro(
  creds: KiroCredentials,
  label = 'oauth-default',
): ProviderApiKey {
  return {
    label,
    apiKey: creds.access,
    refreshToken: creds.refresh,
    createdAt: nowIso(),
    expiresAt: new Date(creds.expires).toISOString(),
    authMethod: creds.authMethod === 'apikey' ? 'api_key' : 'oauth',
    tokenType: 'bearer',
    profileArn: creds.profileArn,
    kiroRegion: creds.region,
    kiroAuthMethod: creds.authMethod,
    kiroStartUrl: creds.startUrl,
    kiroIsEnterprise: creds.isEnterprise,
    kiroClientId: creds.clientId || undefined,
    kiroClientSecret: creds.clientSecret || undefined,
    ...(creds.authMethod === 'external-idp'
      ? { kiroTokenEndpoint: creds.refresh.split('|')[2] }
      : {}),
  } as ProviderApiKey;
}

async function liveModelIds(creds: KiroCredentials, fetchImpl: typeof fetch): Promise<string[]> {
  try {
    const models = await updateKiroModelsCache(
      creds.access,
      resolveApiRegion(creds.region),
      creds.profileArn,
      fetchImpl,
    );
    if (models.length > 0) return models.map((model) => model.id);
  } catch (error) {
    process.stderr.write(
      `Kiro model list could not be fetched, using built-in list: ${toErrorMessage(error)}\n`,
    );
  }
  return [...KIRO_MODEL_IDS];
}

async function outcome(
  creds: KiroCredentials,
  label?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderAuthOutcome> {
  return {
    providerId: PROVIDER_ID,
    family: FAMILY,
    baseUrl: `https://runtime.${creds.region || DEFAULT_REGION}.kiro.dev/`,
    models: await liveModelIds(creds, fetchImpl),
    credential: credentialFromKiro(creds, label),
  };
}

async function registerAndAuthorize(
  startUrl: string,
  region: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
): Promise<{ clientId: string; clientSecret: string; oidcEndpoint: string; devAuth: DeviceAuth } | undefined> {
  const oidcEndpoint = `https://oidc.${region}.amazonaws.com`;
  const requestSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(15_000)])
    : AbortSignal.timeout(15_000);
  const registration = await fetchImpl(`${oidcEndpoint}/client/register`, {
    method: 'POST',
    headers: OIDC_HEADERS,
    body: JSON.stringify({
      clientName: 'WrongStack',
      clientType: 'public',
      scopes: SSO_SCOPES,
      grantTypes: ['urn:ietf:params:oauth:grant-type:device_code', 'refresh_token'],
    }),
    signal: requestSignal,
  });
  if (!registration.ok) return undefined;
  const { clientId, clientSecret } = (await registration.json()) as {
    clientId: string;
    clientSecret: string;
  };
  const device = await fetchImpl(`${oidcEndpoint}/device_authorization`, {
    method: 'POST',
    headers: OIDC_HEADERS,
    body: JSON.stringify({ clientId, clientSecret, startUrl }),
    signal: requestSignal,
  });
  if (!device.ok) return undefined;
  return {
    clientId,
    clientSecret,
    oidcEndpoint,
    devAuth: (await device.json()) as DeviceAuth,
  };
}

async function pollDeviceCode(
  clientId: string,
  clientSecret: string,
  region: string,
  oidcEndpoint: string,
  devAuth: DeviceAuth,
  startUrl: string,
  signal: AbortSignal | undefined,
  fetchImpl: typeof fetch,
): Promise<KiroCredentials> {
  const deadline = Date.now() + (devAuth.expiresIn || 600) * 1000;
  const baseInterval = (devAuth.interval || 5) * 1000;
  let interval = baseInterval;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw signal.reason ?? new Error('Login cancelled');
    await abortableSleep(interval, signal);
    const response = await fetchImpl(`${oidcEndpoint}/token`, {
      method: 'POST',
      headers: OIDC_HEADERS,
      body: JSON.stringify({
        clientId,
        clientSecret,
        deviceCode: devAuth.deviceCode,
        grantType: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
      signal: signal ?? null,
    });
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      accessToken?: string;
      refreshToken?: string;
      expiresIn?: number;
    };
    if (!data.error && data.accessToken && data.refreshToken) {
      return {
        access: data.accessToken,
        refresh: `${data.refreshToken}|${clientId}|${clientSecret}|idc`,
        expires: Date.now() + (data.expiresIn || 3600) * 1000 - 5 * 60_000,
        clientId,
        clientSecret,
        region,
        authMethod: 'idc',
        startUrl,
        ...(builderIdProfileArn(startUrl)
          ? { profileArn: builderIdProfileArn(startUrl) }
          : {}),
        isEnterprise: startUrl !== BUILDER_ID_START_URL,
      };
    }
    if (data.error === 'authorization_pending') continue;
    if (data.error === 'slow_down') {
      interval += baseInterval;
      continue;
    }
    throw new Error(`Kiro authorization failed: ${data.error ?? response.statusText}`);
  }
  throw new Error('Kiro authorization timed out');
}

async function startDeviceLogin(args: {
  startUrl: string;
  region?: string | undefined;
  fetchImpl: typeof fetch;
  signal: AbortSignal | undefined;
}): Promise<{ session: ProviderAuthSession }> {
  let resolved: Awaited<ReturnType<typeof registerAndAuthorize>>;
  let region = args.region;
  if (region) {
    resolved = await registerAndAuthorize(args.startUrl, region, args.fetchImpl, args.signal);
  } else {
    for (const candidate of IDC_PROBE_REGIONS) {
      resolved = await registerAndAuthorize(
        args.startUrl,
        candidate,
        args.fetchImpl,
        args.signal,
      ).catch(() => undefined);
      if (resolved) {
        region = candidate;
        break;
      }
    }
  }
  if (!resolved || !region) {
    throw new Error(
      `Kiro Identity Center region detection failed for ${args.startUrl}. Set KIRO_SSO_REGION.`,
    );
  }
  const owner = new AbortController();
  const signal = args.signal
    ? AbortSignal.any([args.signal, owner.signal])
    : owner.signal;
  const { clientId, clientSecret, oidcEndpoint, devAuth } = resolved;
  let completion: Promise<ProviderAuthOutcome | null> | undefined;
  return {
    session: {
      strategyId: 'kiro',
      providerId: PROVIDER_ID,
      interaction: {
        type: 'device_code',
        verificationUri: devAuth.verificationUriComplete || devAuth.verificationUri,
        userCode: devAuth.userCode,
      },
      waitForCompletion(waitSignal) {
        completion ??= pollDeviceCode(
          clientId,
          clientSecret,
          region,
          oidcEndpoint,
          devAuth,
          args.startUrl,
          waitSignal ? AbortSignal.any([signal, waitSignal]) : signal,
          args.fetchImpl,
        ).then(
          (creds) => outcome(creds, undefined, args.fetchImpl),
          (error) => {
            if (signal.aborted) return null;
            throw error;
          },
        );
        return completion;
      },
      completeWithCode() {
        return Promise.reject(
          new Error('Approve the Kiro device code in your browser; no redirect paste is needed.'),
        );
      },
      close() {
        owner.abort();
      },
    },
  };
}

function cachedCredential(): KiroCredentials | undefined {
  return (
    getKiroCliSocialToken() ??
    getKiroCliCredentials() ??
    getKiroIdeCredentials() ??
    undefined
  );
}

function hasCachedCredential(): boolean {
  return (
    cachedCredential() !== undefined ||
    getKiroCliSocialTokenAllowExpired() !== undefined ||
    getKiroCliCredentialsAllowExpired() !== undefined ||
    getKiroIdeCredentialsAllowExpired() !== undefined
  );
}

async function refreshCached(creds: KiroCredentials): Promise<KiroCredentials> {
  const packed = creds.refresh.split('|');
  const method = creds.authMethod;
  if (method === 'desktop') {
    return refreshKiroGrant(
      { refreshToken: packed[0] ?? '', authMethod: 'desktop', region: creds.region },
      new AbortController().signal,
    );
  }
  if (method === 'external-idp') {
    return refreshKiroGrant(
      {
        refreshToken: packed[0] ?? '',
        authMethod: 'external-idp',
        clientId: creds.clientId,
        tokenEndpoint: packed[2] ?? '',
        region: creds.region,
      },
      new AbortController().signal,
    );
  }
  return refreshKiroGrant(
    {
      refreshToken: packed[0] ?? '',
      authMethod: 'idc',
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      region: creds.region,
    },
    new AbortController().signal,
  );
}

async function completeCached(): Promise<ProviderAuthOutcome> {
  const valid = cachedCredential();
  if (valid) return outcome(valid);
  const expired =
    getKiroCliSocialTokenAllowExpired() ??
    getKiroCliCredentialsAllowExpired() ??
    getKiroIdeCredentialsAllowExpired();
  if (expired) {
    try {
      return outcome(await refreshCached(expired));
    } catch {
      // Fall through to the explicit guidance below.
    }
  }
  throw new Error(
    'No Kiro login found on this machine. Install kiro-cli and run `kiro-cli login`, ' +
      'or use Kiro Builder ID, Google, GitHub, or an API key.',
  );
}

function noneSession(run: () => Promise<ProviderAuthOutcome>): ProviderAuthSession {
  let completion: Promise<ProviderAuthOutcome | null> | undefined;
  return {
    strategyId: 'kiro',
    providerId: PROVIDER_ID,
    interaction: { type: 'none' },
    waitForCompletion() {
      completion ??= run().then(
        (value) => value,
        (error) => {
          throw error;
        },
      );
      return completion;
    },
    completeWithCode() {
      return Promise.reject(new Error('This Kiro sign-in does not accept a pasted code.'));
    },
    close() {
      // The underlying process, when any, is bounded by its own timeout.
    },
  };
}

async function loginViaKiroCli(provider: 'google' | 'github'): Promise<ProviderAuthOutcome> {
  const previous = getKiroCliSocialToken() ?? getKiroCliCredentials();
  try {
    execFileSync('kiro-cli', ['login', '--license', 'free'], {
      timeout: 120_000,
      stdio: 'inherit',
      env: buildChildEnv(),
    });
  } catch (error) {
    throw new Error(
      `kiro-cli ${provider} login failed: ${
        toErrorMessage(error)
      }. Install kiro-cli and make sure it is on PATH.`,
    );
  }
  const creds = getKiroCliSocialToken();
  if (!creds) {
    if (previous) {
      throw new Error(
        `kiro-cli did not create a ${provider} social login. Complete the browser flow and try again.`,
      );
    }
    throw new Error(
      `kiro-cli ${provider} login completed but no social credential was stored. ` +
        'Complete the browser flow and try again.',
    );
  }
  return outcome(creds);
}

async function apiKeyOutcome(
  apiKey: string,
  fetchImpl: typeof fetch,
): Promise<ProviderAuthOutcome> {
  return outcome(await loginKiroWithApiKey(apiKey, fetchImpl), 'default', fetchImpl);
}

function strategy(
  id: string,
  label: string,
  description: string,
  aliases: string[],
  interactionTypes: Array<'browser' | 'device_code' | 'none'>,
  begin: (signal?: AbortSignal) => Promise<ProviderAuthSession>,
): ProviderAuthStrategy {
  return {
    id,
    providerId: PROVIDER_ID,
    label,
    description,
    aliases,
    interactionTypes,
    async begin(_deps, signal) {
      return begin(signal);
    },
  };
}

export function createKiroAuthStrategies(
  fetchImpl: typeof fetch = fetch,
): ProviderAuthStrategy[] {
  const builder = strategy(
    'kiro',
    'Kiro',
    'Builder ID / Google / GitHub / IAM Identity Center / API key',
    [],
    ['device_code', 'none'],
    async (signal) => {
      const apiKey = process.env['KIRO_API_KEY']?.trim();
      if (apiKey) return noneSession(() => apiKeyOutcome(apiKey, fetchImpl));
      if (hasCachedCredential()) return noneSession(() => completeCached());
      return (
        await startDeviceLogin({
          startUrl: BUILDER_ID_START_URL,
          region: 'us-east-1',
          fetchImpl,
          signal,
        })
      ).session;
    },
  );
  return [
    builder,
    strategy(
      'kiro-builder-id',
      'Kiro Builder ID',
      'AWS Builder ID device sign-in',
      ['kiro-builder'],
      ['device_code'],
      async (signal) =>
        (
          await startDeviceLogin({
            startUrl: BUILDER_ID_START_URL,
            region: 'us-east-1',
            fetchImpl,
            signal,
          })
        ).session,
    ),
    strategy(
      'kiro-idc',
      'Kiro IAM Identity Center',
      'Organization IAM Identity Center device sign-in',
      ['kiro-identity-center', 'kiro-sso'],
      ['device_code'],
      async (signal) => {
        const startUrl = process.env['KIRO_START_URL']?.trim();
        if (!startUrl) {
          throw new Error(
            'Set KIRO_START_URL to your IAM Identity Center start URL (for example https://company.awsapps.com/start).',
          );
        }
        return (
          await startDeviceLogin({
            startUrl,
            region: process.env['KIRO_SSO_REGION']?.trim() || undefined,
            fetchImpl,
            signal,
          })
        ).session;
      },
    ),
    strategy(
      'kiro-google',
      'Kiro Google',
      'Google social login through kiro-cli',
      ['kiro-social-google'],
      ['none'],
      async () => noneSession(async () => loginViaKiroCli('google')),
    ),
    strategy(
      'kiro-github',
      'Kiro GitHub',
      'GitHub social login through kiro-cli',
      ['kiro-social-github'],
      ['none'],
      async () => noneSession(async () => loginViaKiroCli('github')),
    ),
    strategy(
      'kiro-cached',
      'Kiro existing login',
      'Use a kiro-cli or Kiro IDE login on this machine',
      ['kiro-cli', 'kiro-ide'],
      ['none'],
      async () => noneSession(() => completeCached()),
    ),
    strategy(
      'kiro-api-key',
      'Kiro API key',
      'Validate KIRO_API_KEY (ksk_...)',
      ['kiro-key'],
      ['none'],
      async () => {
        const apiKey = process.env['KIRO_API_KEY']?.trim();
        if (!apiKey) {
          throw new Error('Set KIRO_API_KEY to a Kiro API key (ksk_...).');
        }
        return noneSession(() => apiKeyOutcome(apiKey, fetchImpl));
      },
    ),
  ];
}

function abortableSleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Exported for the `wstack auth kiro --api-key` direct path. */
export async function loginKiroApiKeyOutcome(
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProviderAuthOutcome> {
  if (!isApiKey(apiKey)) {
    throw new Error("Invalid Kiro API key. Expected a key beginning with 'ksk_'.");
  }
  return apiKeyOutcome(apiKey, fetchImpl);
}

export { PROVIDER_ID as KIRO_PROVIDER_ID, FAMILY as KIRO_FAMILY, isApiKey };
