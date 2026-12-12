/**
 * Codex / "Sign in with ChatGPT" — the OAuth wire protocol, in one place.
 *
 * This existed three times: the CLI terminal flow
 * (`packages/cli/src/auth-menu/openai-codex-oauth.ts`), the headless WebUI
 * flow (`./chatgpt.ts`), and the runtime provider's refresh path
 * (`../openai-codex.ts`, whose header said in as many words "mirror packages/cli
 * auth-menu/openai-codex-oauth"). Three copies of the same client id, token
 * endpoint, request bodies, and response validation.
 *
 * That is not a style problem. The abort-listener leak fixed in 2026-08 was
 * present in two of the three copies and absent from the one that had already
 * been corrected — the copies drift silently because nothing makes them agree.
 * A rotated client id or a changed token-endpoint contract would have to be
 * found and applied three times, and being wrong in one of them means one
 * surface silently stops authenticating.
 *
 * Placement: `oauth/` rather than beside the provider, and deliberately free of
 * any import from `../openai-codex.js`. `openai-codex-account.ts` was already
 * split out so the OAuth entry could derive an account id "without bundling the
 * whole Codex provider"; this module keeps that direction — the provider
 * imports the protocol, never the reverse. Model discovery lives separately in
 * `./codex-models.ts` so the provider does not pull the models catalog in just
 * to refresh a token.
 *
 * @module oauth/codex-protocol
 */

import { createRequire } from 'node:module';
import { arch as osArch, release as osRelease, type as osType } from 'node:os';
import {
  FetchError,
  type ModelsRegistry,
  ParseError,
  ProviderError,
} from '@wrongstack/contracts/types';

/** OAuth error codes meaning the stored refresh token can never be used again. */
const CODEX_DEAD_SESSION_CODES: ReadonlySet<string> = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
]);

// ── Constants (verified against the real Codex CLI) ─────────────────────────

export const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const CODEX_AUTH_BASE_URL = 'https://auth.openai.com';
export const CODEX_AUTHORIZE_URL = `${CODEX_AUTH_BASE_URL}/oauth/authorize`;
export const CODEX_TOKEN_URL = `${CODEX_AUTH_BASE_URL}/oauth/token`;
export const CODEX_REDIRECT_PORT = 1455;
export const CODEX_FALLBACK_REDIRECT_PORT = 1457;
export const CODEX_REDIRECT_HOST = '127.0.0.1';
export const CODEX_REDIRECT_PATH = '/auth/callback';
export const CODEX_SCOPE =
  'openid profile email offline_access api.connectors.read api.connectors.invoke';
/** Telemetry/branding tag sent to authorize + as a request header. Free-form. */
export const CODEX_ORIGINATOR = 'wrongstack';
/**
 * Codex **protocol** version advertised to the ChatGPT backend as
 * `?client_version=` on `/codex/models`.
 *
 * This is deliberately NOT WrongStack's own package version. The value is read
 * in the official Codex CLI's version space: the backend compares it as semver
 * against each model's `minimal_client_version` and hides the models a client
 * that old could not drive. Verified live against the ChatGPT backend —
 * `0.152.9` hides `gpt-6-astra` (min 0.153.0) while `0.153.0` reveals it, and a
 * non-semver value is rejected with `{"detail":"Invalid client_version format"}`.
 *
 * Sending WrongStack's version instead only ever worked by numeric accident
 * (1.0.3 happens to sort above every current minimum) and fails in both
 * directions: a WrongStack `0.9.x` would silently lose models, and any future
 * minimum above our version would too — while claiming a Codex version whose
 * wire this transport does not actually implement invites the backend to offer
 * models it cannot drive.
 *
 * So: pin the real Codex release this transport has been verified against, and
 * bump it deliberately after checking the wire, never automatically.
 * The client's own identity travels separately, in `originator` and the
 * User-Agent, which stay WrongStack's.
 *
 * A stale pin fails silently, so check it whenever a model is "missing". The
 * gate is NOT only `minimal_client_version`: on 2026-10-05 the backend hid
 * `gpt-6.1-sol` (published minimum 0.153.0) from every version below 0.159.0
 * and `gpt-6-sol` / `gpt-6-luna` (minimum 0.155.0) below 0.155.0, so the old
 * 0.153.4 pin served 5 of the account's 8 models and none of the retirement
 * notices (`upgrade`). The new models share the catalog traits of gpt-6-astra
 * (`use_responses_lite`, `tool_mode: code_mode_only`), which this transport
 * already drives. On 2026-11-18 `gpt-6.2-sol` / `gpt-6.2-astra` (published
 * minimum 0.166.0) were absent at 0.160.0 and listed at 0.170.0, with the same
 * `use_responses_lite` / `tool_mode` traits as the 6.1 line. On 2026-12-11
 * `gpt-6.3-astra` (published minimum again 0.166.0) was absent at 0.170.0 and
 * listed at 0.177.1, with the same traits; chat requests to it succeed at
 * either version, so the gate is on the catalog listing only.
 * Compare against `npm view @openai/codex version`.
 * `WRONGSTACK_CODEX_CLIENT_VERSION` overrides the pin without a release; see
 * {@link codexClientVersion}.
 */
export const CODEX_CLIENT_VERSION = '0.177.1';

const CODEX_CLIENT_VERSION_ENV = 'WRONGSTACK_CODEX_CLIENT_VERSION';

/**
 * The `client_version` to advertise: the pin, or a semver override from
 * `WRONGSTACK_CODEX_CLIENT_VERSION`. Codex ships roughly weekly and new models
 * appear behind newer versions, so a user can unhide a fresh rollout without
 * waiting for a WrongStack release. A malformed override is ignored rather
 * than sent — the backend answers 400 to anything that is not semver.
 */
export function codexClientVersion(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[CODEX_CLIENT_VERSION_ENV]?.trim();
  if (override && SEMVER.test(override)) return override;
  return catalogSlot().version ?? CODEX_CLIENT_VERSION;
}

const SEMVER = /^\d+\.\d+\.\d+$/;

/** The ChatGPT account providers whose overlay entries carry `client_version`. */
const CATALOG_CLIENT_VERSION_PROVIDERS = ['openai-codex', 'openai-chatgpt'] as const;

/**
 * A newer `client_version` taken from the curated overlay, or undefined.
 *
 * The pin above ships with the binary, so every Codex rollout that gates a new
 * model behind a newer version used to need a WrongStack release. Installed
 * binaries read the overlay (`packages/cli/data/providers.json`) from GitHub
 * `main`, and `scripts/sync-chatgpt-overlay.mjs` records there the version the
 * catalog was verified at — so a single push reaches every install built
 * with this code, from its next catalog refresh. The
 * overlay can only RAISE the pin: a value at or below it, or one that is not
 * plain semver, is ignored. `WRONGSTACK_CODEX_CLIENT_VERSION` still wins.
 */
const CATALOG_SLOT = Symbol.for('wrongstack.providers.codexCatalogClientVersion');

/**
 * Held on `globalThis`, not in a module variable: the package build emits this
 * file into both the `@wrongstack/providers` and `@wrongstack/providers/oauth`
 * bundles. Boot sets the value through `/oauth`, and account discovery reads it
 * from the main entry, so a module variable would leave discovery on the pin.
 */
function catalogSlot(): { version?: string | undefined } {
  const host = globalThis as unknown as Record<symbol, { version?: string | undefined }>;
  host[CATALOG_SLOT] ??= {};
  return host[CATALOG_SLOT];
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * The highest valid `client_version` the catalog's ChatGPT account entries
 * carry, if it is above the pin; otherwise undefined.
 */
export function codexClientVersionFromCatalog(payload: unknown): string | undefined {
  if (!payload || typeof payload !== 'object') return undefined;
  let best: string | undefined;
  for (const id of CATALOG_CLIENT_VERSION_PROVIDERS) {
    const entry = (payload as Record<string, unknown>)[id];
    if (!entry || typeof entry !== 'object') continue;
    const raw = (entry as Record<string, unknown>)['client_version'];
    if (typeof raw !== 'string') continue;
    const value = raw.trim();
    if (!SEMVER.test(value)) continue;
    if (compareSemver(value, CODEX_CLIENT_VERSION) <= 0) continue;
    if (!best || compareSemver(value, best) > 0) best = value;
  }
  return best;
}

/** Set (or clear) the overlay's `client_version` from a catalog payload. */
export function applyCatalogCodexClientVersion(payload: unknown): void {
  catalogSlot().version = codexClientVersionFromCatalog(payload);
}

/**
 * Keep {@link codexClientVersion} in step with a models catalog: every publish
 * (load, refresh, overlay merge) re-reads the overlay's `client_version`.
 * Returns the unsubscribe function.
 */
export function followCatalogCodexClientVersion(
  registry: Pick<ModelsRegistry, 'onCatalogChanged'>,
): () => void {
  return registry.onCatalogChanged?.(applyCatalogCodexClientVersion) ?? (() => {});
}
/**
 * The client's own identity, sent as `User-Agent` on every ChatGPT-backend call.
 *
 * Shape mirrors the official client's
 * (`{originator}/{version} ({os}; {arch}) {terminal}`) so the backend's parsing
 * and telemetry see a familiar string, but the originator and the version are
 * OURS. This is the counterpart to {@link CODEX_CLIENT_VERSION}: identity here,
 * protocol capability there. Collapsing the two — sending WrongStack's package
 * version as `client_version`, or Codex's as our User-Agent — is what made the
 * catalog gate depend on an unrelated release number.
 *
 * Verified live: the backend does NOT gate on originator or User-Agent. Both
 * `/codex/models` and `/codex/responses` answer 200 for `wrongstack/…`, so the
 * long-standing comment claiming the endpoint required the official
 * `codex_cli_rs` User-Agent was describing a gate that is not there.
 */
export const CODEX_USER_AGENT = `${CODEX_ORIGINATOR}/${readWrongStackVersion()} (${
  process.platform === 'win32' ? 'Windows' : osType()
} ${osRelease()}; ${osArch()}) unknown`;

function readWrongStackVersion(): string {
  const require_ = createRequire(import.meta.url);
  for (const rel of ['../../package.json', '../../../package.json']) {
    try {
      const pkg = require_(rel) as { version?: unknown };
      if (typeof pkg.version === 'string' && pkg.version.length > 0) return pkg.version;
    } catch {
      // try the next candidate
    }
  }
  return '0.0.0';
}

/** Canonical provider id under which ChatGPT-login credentials are stored. */
export const CODEX_PROVIDER_ID = 'openai-codex';
/** Default ChatGPT Codex backend base, matching the official client's provider URL. */
export const CODEX_BASE_URL = 'https://chatgpt.com/backend-api/codex';

/** Request timeout for the token endpoint, in milliseconds. */
const TOKEN_TIMEOUT_MS = 30_000;
/** Conservative fallback when an otherwise valid OAuth response omits expiry metadata. */
const FALLBACK_ACCESS_TOKEN_TTL_MS = 60 * 60 * 1000;

/** Normalize legacy/root overrides to the ChatGPT Codex backend root. */
export function codexBackendBaseUrl(baseUrl?: string): string {
  const raw = (baseUrl?.trim() || CODEX_BASE_URL).replace(/\/+$/, '');
  if (raw.endsWith('/codex/responses')) return raw.slice(0, -'/responses'.length);
  if (raw.endsWith('/codex/models')) return raw.slice(0, -'/models'.length);
  if (raw.endsWith('/codex')) return raw;
  return `${raw}/codex`;
}

export function codexResponsesUrl(baseUrl?: string): string {
  return `${codexBackendBaseUrl(baseUrl)}/responses`;
}

export function codexModelsUrl(baseUrl?: string): string {
  return `${codexBackendBaseUrl(baseUrl)}/models`;
}

/**
 * The account usage endpoint (`GET /wham/usage`) — plan windows, credits and
 * additional limits, the read behind the official client's `/status`. It is
 * a status read on the ChatGPT backend root, not the `/codex` route, and it
 * spends no model call.
 */
export function codexUsageUrl(baseUrl?: string): string {
  const codexRoot = codexBackendBaseUrl(baseUrl);
  return `${codexRoot.slice(0, -'/codex'.length)}/wham/usage`;
}

// ── Authorize URL ───────────────────────────────────────────────────────────

export function codexRedirectUri(port: number): string {
  return `http://localhost:${port}${CODEX_REDIRECT_PATH}`;
}

/** Build the full authorize URL with all Codex-required query params. */
export function buildCodexAuthorizeUrl(
  challenge: string,
  state: string,
  port = CODEX_REDIRECT_PORT,
): string {
  const url = new URL(CODEX_AUTHORIZE_URL);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', CODEX_CLIENT_ID);
  url.searchParams.set('redirect_uri', codexRedirectUri(port));
  url.searchParams.set('scope', CODEX_SCOPE);
  url.searchParams.set('code_challenge', challenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', state);
  url.searchParams.set('id_token_add_organizations', 'true');
  url.searchParams.set('codex_cli_simplified_flow', 'true');
  url.searchParams.set('originator', CODEX_ORIGINATOR);
  return url.toString();
}

// ── Token endpoint ──────────────────────────────────────────────────────────

export interface CodexTokens {
  access: string;
  refresh: string;
  /** Absolute expiry in epoch milliseconds. */
  expires: number;
  idToken?: string | undefined;
}

interface TokenEndpointResponse {
  access_token?: unknown;
  refresh_token?: unknown;
  expires_in?: number;
  id_token?: string;
}

function jwtExpiryMs(token: string): number | undefined {
  try {
    const payload = token.split('.')[1];
    if (!payload) return undefined;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof decoded.exp === 'number' && Number.isFinite(decoded.exp) && decoded.exp > 0
      ? decoded.exp * 1000
      : undefined;
  } catch {
    return undefined;
  }
}

function withTimeout(signal: AbortSignal | undefined, ms: number): AbortSignal {
  return signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms);
}

/**
 * Validate a token-endpoint response into {@link CodexTokens}.
 *
 * The real status is preserved on the thrown {@link FetchError}: `recoverable`
 * is derived from it (429/5xx → true), so collapsing a transient 503 into a
 * fixed 401 made callers drop the credential and force a re-login instead of
 * retrying. The provider's own copy of this had already learned that; the
 * shared version keeps the lesson.
 */
export async function readCodexTokenResponse(
  res: Response,
  op: string,
  currentRefreshToken?: string,
): Promise<CodexTokens> {
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    // Only the OAuth error CODE leaves this function: the response body can
    // echo request fields, and it used to be pasted verbatim into the message.
    let code: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: unknown } | null;
      const raw =
        typeof parsed?.error === 'object'
          ? (parsed.error as { code?: unknown })?.code
          : parsed?.error;
      if (typeof raw === 'string' && /^[a-z0-9_.-]{1,100}$/i.test(raw)) code = raw;
    } catch {
      // not JSON
    }
    const detail = code ? `${res.status}, ${code}` : String(res.status);
    if (op === 'refresh') {
      // A refresh runs on a request's path, so it must speak the provider error
      // contract: retry a transient 429/5xx, and stop with a sign-in hint when
      // the refresh token itself is dead.
      const deadSession =
        res.status === 401 ||
        res.status === 403 ||
        (code !== undefined && CODEX_DEAD_SESSION_CODES.has(code));
      throw new ProviderError(
        `Codex token refresh failed (${detail}).${
          deadSession ? ' Sign in with ChatGPT again: wstack auth login chatgpt' : ''
        }`,
        res.status,
        !deadSession && (res.status === 429 || res.status >= 500),
        CODEX_PROVIDER_ID,
        {
          body: { code: code ?? 'oauth_failed' },
          ...(deadSession ? { kind: 'auth' as const } : {}),
        },
      );
    }
    throw new FetchError({
      message: `Codex token ${op} failed (${detail})`,
      status: res.status,
      context: { provider: CODEX_PROVIDER_ID, op, url: CODEX_TOKEN_URL },
    });
  }
  let json: TokenEndpointResponse | null;
  try {
    json = (await res.json()) as TokenEndpointResponse | null;
  } catch (cause) {
    throw new ParseError({
      message: `Codex token ${op} response was not valid JSON`,
      source: 'openai-codex-token-response',
      context: { op },
      cause,
    });
  }
  const refresh = json?.refresh_token ?? currentRefreshToken;
  if (
    typeof json?.access_token !== 'string' ||
    json.access_token.trim().length === 0 ||
    typeof refresh !== 'string' ||
    refresh.trim().length === 0
  ) {
    throw new ParseError({
      message: `Codex token ${op} response missing fields`,
      source: 'openai-codex-token-response',
      context: { op },
    });
  }
  const expiresFromDuration =
    typeof json.expires_in === 'number' && Number.isFinite(json.expires_in) && json.expires_in > 0
      ? Date.now() + json.expires_in * 1000
      : undefined;
  return {
    access: json.access_token,
    refresh,
    expires:
      expiresFromDuration ??
      jwtExpiryMs(json.access_token) ??
      Date.now() + FALLBACK_ACCESS_TOKEN_TTL_MS,
    idToken: json.id_token,
  };
}

/** Exchange an authorization code (+ PKCE verifier) for tokens. */
export async function exchangeCodexAuthorizationCode(
  code: string,
  verifier: string,
  signal?: AbortSignal,
  port = CODEX_REDIRECT_PORT,
): Promise<CodexTokens> {
  return exchangeCodexCode(code, verifier, codexRedirectUri(port), signal);
}

export async function exchangeCodexDeviceCode(
  code: string,
  verifier: string,
  signal: AbortSignal,
): Promise<CodexTokens> {
  return exchangeCodexCode(code, verifier, `${CODEX_AUTH_BASE_URL}/deviceauth/callback`, signal);
}

async function exchangeCodexCode(
  code: string,
  verifier: string,
  redirectUri: string,
  signal?: AbortSignal,
): Promise<CodexTokens> {
  const res = await fetch(CODEX_TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: CODEX_CLIENT_ID,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    }).toString(),
    signal: withTimeout(signal, TOKEN_TIMEOUT_MS),
  });
  return readCodexTokenResponse(res, 'exchange');
}

/**
 * Refresh an expired access token using the stored refresh token. Codex
 * rotates the refresh token on every refresh, so the caller must persist the
 * returned `refresh` value, not the one it passed in.
 */
export async function refreshCodexTokens(
  refreshToken: string,
  signal?: AbortSignal,
): Promise<CodexTokens> {
  const res = await fetch(CODEX_TOKEN_URL, {
    method: 'POST',
    // The official Codex client uses JSON for refresh (authorization-code
    // exchange remains form encoded). The refresh response may omit both
    // `expires_in` and a replacement refresh token.
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      client_id: CODEX_CLIENT_ID,
      refresh_token: refreshToken,
    }),
    signal: withTimeout(signal, TOKEN_TIMEOUT_MS),
  });
  return readCodexTokenResponse(res, 'refresh', refreshToken);
}
