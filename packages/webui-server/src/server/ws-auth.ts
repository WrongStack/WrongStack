/**
 * WebSocket connection authentication for the WebUI server.
 *
 * Three layered defenses, all enforced in {@link verifyClient}:
 *  1. **DNS-rebinding guard** ({@link hostHeaderOk}) — on a loopback bind the
 *     `Host` header must itself be a loopback name, so a rebound attacker page
 *     (`Host: evil.com`) is rejected even though its TCP peer is 127.0.0.1.
 *  2. **Shared-token auth** ({@link tokenMatches}, constant-time) — required for
 *     any non-loopback origin and for non-browser clients reaching a publicly
 *     bound socket. Tokens are accepted via `Cookie: ws_token=…` (preferred;
 *     set by the `/ws-auth` HTTP endpoint with HttpOnly+SameSite=Strict) OR
 *     `?token=…` URL query param (non-browser fallback).
 *  3. **Loopback bootstrap** — same-machine browser origins are allowed without
 *     a token; the Host-header guard above already blocks cross-site pages.
 *
 * Browser clients (those that send an `Origin` header) authenticate via the
 * HttpOnly cookie by default — the URL `?token=` path is rejected for them,
 * closing the C-598 (Information Exposure Through Query String) class (token in
 * browser history / referrer / proxy logs). The only browser URL-token exception
 * is an explicit public-WS tunnel URL whose origin is allowlisted by the server;
 * that covers separate HTTP/WS hostnames where cookies cannot cross hosts.
 * Non-browser clients (no `Origin`: curl, scripts, tests) keep the URL-token
 * path for ergonomics — query-string exposure is a browser-only concern.
 *
 * Extracted from `index.ts` as pure functions so the auth contract can be unit
 * tested without standing up a real `http.Server`/`WebSocketServer`. `index.ts`
 * builds a thin closure that pulls the fields below off the incoming request.
 */
import { isLoopbackHost as isLoopbackHostCore } from '@wrongstack/hq';
import { timingSafeTokenEqual } from '@wrongstack/primitives';

/** A hostname that refers to the local machine. */
export function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (normalized === 'localhost') return true;
  // Delegate to core's authoritative isLoopbackHost which uses net.isIP()
  // to validate the address and checks the full 127.0.0.0/8 block for IPv4
  // and ::1 for IPv6.
  return isLoopbackHostCore(normalized);
}

/** Effective port of a URL, filling in the protocol default when implicit. */
function effectivePort(url: URL): string {
  if (url.port) return url.port;
  return url.protocol === 'https:' ? '443' : '80';
}

/**
 * Check if an origin is a trusted loopback browser origin *for this server*.
 *
 * WS-003: the WebSocket handshake is exempt from the same-origin policy, so a
 * hostname-only check trusts every other process listening on this machine — a
 * second dev server, a local app's UI, a notebook kernel. Any XSS on any of
 * those origins could then open a tokenless socket here and drive the agent.
 *
 * The `Host` header carries the authority the browser actually connected to, so
 * comparing the Origin hostname and effective port against it is the authority
 * portion of a genuine same-origin test and needs no extra plumbing. Loopback
 * aliases are deliberately distinct (`localhost` is not `127.0.0.1`), and
 * non-http(s) schemes (file://, data://) are rejected outright.
 */
function parseHostAuthority(hostHeader: string | undefined, protocol = 'http:'): URL | null {
  const host = (hostHeader ?? '').trim();
  if (!host || /[\s/\\@?#]/.test(host)) return null;
  try {
    const parsed = new URL(`${protocol}//${host}`);
    if (
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function parseHttpOrigin(origin: string): URL | null {
  const raw = origin.trim();
  if (!raw || /[\s\\@?#]/.test(raw)) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isLoopbackHostHeader(hostHeader: string | undefined): boolean {
  const parsed = parseHostAuthority(hostHeader);
  return parsed !== null && isLoopbackHostname(parsed.hostname);
}

function isTrustedLoopbackOrigin(origin: string, hostHeader: string | undefined): boolean {
  const url = parseHttpOrigin(origin);
  if (!url || !isLoopbackHostname(url.hostname)) return false;
  const hostUrl = parseHostAuthority(hostHeader, url.protocol);
  if (!hostUrl || !isLoopbackHostname(hostUrl.hostname)) return false;

  return (
    normalizeHostname(url.hostname) === normalizeHostname(hostUrl.hostname) &&
    effectivePort(url) === effectivePort(hostUrl)
  );
}

/** True only when a browser Origin names the exact request authority. */
function originMatchesHost(origin: string, hostHeader: string | undefined): boolean {
  const originUrl = parseHttpOrigin(origin);
  if (!originUrl) return false;
  const requestUrl = parseHostAuthority(hostHeader, originUrl.protocol);
  if (!requestUrl) return false;
  return (
    normalizeHostname(originUrl.hostname) === normalizeHostname(requestUrl.hostname) &&
    effectivePort(originUrl) === effectivePort(requestUrl)
  );
}

/** True when the server is bound to a loopback interface (vs. LAN/0.0.0.0). */
export function isLoopbackBind(wsHost: string): boolean {
  return isLoopbackHostCore(wsHost) || wsHost === 'localhost';
}

/**
 * True when the server is bound to a wildcard address that exposes it on every
 * interface — IPv4 `0.0.0.0` OR IPv6 `::` (and its bracketed form). The
 * "LAN exposure = deny" guards below must treat both families identically; a
 * `::` bind is exactly as exposed as `0.0.0.0` and previously slipped past the
 * `wsHost === '0.0.0.0'` string check.
 */
export function isWildcardBind(wsHost: string): boolean {
  return wsHost === '0.0.0.0' || wsHost === '::' || wsHost === '[::]';
}

function normalizeHostname(hostname: string): string {
  const h = hostname.trim().toLowerCase();
  return h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h;
}

function allowedHostname(hostname: string, allowedHostnames?: readonly string[]): boolean {
  const normalized = normalizeHostname(hostname);
  return (allowedHostnames ?? []).some((candidate) => normalizeHostname(candidate) === normalized);
}

/**
 * Constant-time comparison of a provided token against the expected one.
 * A length mismatch short-circuits (lengths aren't secret); equal-length
 * inputs are compared with `timingSafeEqual` so the token can't be recovered
 * byte-by-byte via response timing.
 */
export function tokenMatches(provided: string | undefined, expected: string): boolean {
  // Delegates to the one definition in `@wrongstack/primitives`. This used to
  // be a hand-copied six lines, and the ACP agent's copy carried a docblock
  // saying it "mirrors tokenMatches in the WebUI server" — which is how four
  // other call sites ended up mirroring neither.
  return timingSafeTokenEqual(provided, expected);
}

/** Pull the `token` query param out of a request URL (`/?token=…`). Parsed as a real query string (so `%XX` and `+` decode exactly as the client encoded them), mirroring `extractTokenFromCookie` below: comparing the raw `%XX` form against the stored token rejects a credential that authenticates fine via the cookie path. */
export function extractToken(url: string): string | undefined {
  try {
    const value = new URL(url, 'http://x').searchParams.get('token');
    // A bare `?token=` carries no credential; the previous regex required
    // `[^&]+`, so keep reporting it as absent rather than as an empty token.
    return value === null || value === '' ? undefined : value;
  } catch {
    const match = url.match(/[?&]token=([^&]*)/);
    if (!match) return undefined;
    const raw = (match[1] as string).replace(/\+/g, ' ');
    if (raw === '') return undefined;
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
}

/**
 * Pull the `ws_token` value out of a Cookie header (`Cookie: ws_token=…`).
 * The WebUI's auth-token cookie is set via `Set-Cookie: ws_token=<token>;
 * HttpOnly; SameSite=Strict; Path=/` from the `/ws-auth` HTTP endpoint. The
 * browser then sends it back automatically on the WS upgrade request —
 * closing the C-598 (Information Exposure Through Query String) class
 * because the token never appears in the URL, browser history, or
 * reverse-proxy access logs.
 *
 * Returns `undefined` if the cookie header is absent or malformed.
 */
export function extractTokenFromCookie(
  cookieHeader: string | string[] | undefined,
): string | undefined {
  if (!cookieHeader) return undefined;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join('; ') : cookieHeader;
  let plain: string | undefined;
  for (const part of raw.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    const name = part.slice(0, eq).trim();
    if (name !== 'ws_token' && name !== '__Host-ws_token') continue;
    // Cookie values are url-encoded in spec; decode for the constant-time
    // compare downstream. Trim trailing whitespace defensively.
    let value: string;
    try {
      value = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      value = part.slice(eq + 1).trim();
    }
    // WS-107: on an HTTPS-fronted deployment the cookie is `__Host-`-prefixed,
    // a name a browser only accepts when it is Secure, Path=/, and Domain-less.
    // Prefer it outright — reading the plain name first would let a cookie
    // injected under the weaker name take precedence over the hardened one,
    // which is the single thing the prefix exists to prevent.
    if (name === '__Host-ws_token') return value;
    plain ??= value;
  }
  return plain;
}

/**
 * DNS-rebinding defense. On a loopback bind, the `Host` header must resolve to
 * a loopback name. When the operator deliberately exposes the socket (wsHost is
 * a LAN/0.0.0.0 address) the Host is legitimately non-loopback, so the guard is
 * skipped and connection auth falls to the token check.
 */
export function hostHeaderOk(input: {
  hostHeader: string | undefined;
  wsHost: string;
  allowedHostnames?: readonly string[] | undefined;
}): boolean {
  if (!isLoopbackBind(input.wsHost)) return true; // operator opted into wider exposure
  const parsed = parseHostAuthority(input.hostHeader);
  if (!parsed) return false;
  return (
    isLoopbackHostname(parsed.hostname) || allowedHostname(parsed.hostname, input.allowedHostnames)
  );
}

/**
 * CSRF / drive-by guard for the HTTP surface (WS-001).
 *
 * The WebSocket upgrade path has always been Origin- and Host-checked, but the
 * plain HTTP `/api/*` surface was not: it built its URL from a hardcoded base,
 * never read `Origin`, and (on the default loopback bind) required no token. A
 * `POST` with `Content-Type: text/plain` is a CORS *simple request*, so any page
 * the user visits could fire one without a preflight — the response being
 * unreadable does not undo the side effect.
 *
 * Policy, mirroring `hasTrustedBrowserOrigin` in the HQ server:
 *  - the `Host` authority must already be trusted (DNS-rebinding guard), and
 *  - when the browser sends `Origin`, it must name that same authority.
 *
 * A missing `Origin` is allowed: same-origin top-level navigations and
 * non-browser clients (curl, the CLI, tests) legitimately omit it, and those
 * cannot be driven by a hostile page.
 */
export function httpRequestOriginOk(input: {
  origin: string | undefined;
  hostHeader: string | undefined;
  wsHost: string;
  allowedHostnames?: readonly string[] | undefined;
}): boolean {
  const { origin, hostHeader, wsHost, allowedHostnames } = input;
  if (!hostHeaderOk({ hostHeader, wsHost, allowedHostnames })) return false;
  if (origin === undefined || origin === '') return true;
  // Firefox sends the literal string "null" for opaque origins (sandboxed
  // iframes, data: documents). Never trust it.
  if (origin === 'null') return false;
  const parsed = parseHttpOrigin(origin);
  if (!parsed) return false;
  const requestHost = parseHostAuthority(hostHeader, parsed.protocol)?.host.toLowerCase();
  if (!requestHost) return false;
  if (parsed.host.toLowerCase() === requestHost) return true;
  // An operator-registered tunnel hostname is an explicit trust decision.
  return allowedHostname(parsed.hostname, allowedHostnames);
}

export interface VerifyClientInput {
  /** Browser `Origin` header, or undefined for non-browser clients. */
  origin?: string | undefined;
  /** Request URL (`req.url`) — carries the `?token=…` query param. */
  url: string;
  /** `Host` header (`req.headers.host`). */
  hostHeader?: string | undefined;
  /** Peer address (`req.socket.remoteAddress`). */
  remoteAddress?: string | undefined;
  /** `Cookie` header (`req.headers.cookie`). Carries `ws_token=…` when the
   *  browser went through `/ws-auth` to set the HttpOnly auth cookie. */
  cookieHeader?: string | string[] | undefined;
  /** Host/interface the WS server is bound to. */
  wsHost: string;
  /** The server's generated auth token. */
  expectedToken: string;
  /** Force token auth even for loopback binds, useful behind public tunnels. */
  requireToken?: boolean | undefined;
  /** Extra Host header names allowed on loopback binds, e.g. a tunnel hostname. */
  allowedHostnames?: readonly string[] | undefined;
  /** Allow browser WS URL tokens for explicit public WS URLs where cookies cannot cross hostnames. */
  allowBrowserUrlToken?: boolean | undefined;
  /**
   * Let a valid `ws_token` cookie authenticate a loopback origin whose **port**
   * differs from this server's (WS-003 opt-out). **Development only.**
   *
   * The Vite dev server and the WS server necessarily occupy different ports
   * (`packages/webui/vite.config.ts` asks for 3456 and auto-advances when the
   * WS server already holds it), so the dev loop cannot satisfy the port check.
   *
   * It must stay opt-in because the cookie proves nothing across ports: cookies
   * are keyed by host, not port, and SameSite computes *site* without the port,
   * so the browser attaches `ws_token` to a socket opened from **any** other
   * localhost origin automatically. Enabling this in a shipped build re-opens
   * exactly the hole WS-003 closed — a second dev server, a local app's UI, or
   * an XSS in either can drive the agent.
   *
   * Wired from `WRONGSTACK_WEBUI_DEV_CROSS_PORT_WS=1`; never defaulted on.
   */
  allowCrossPortLoopbackCookie?: boolean | undefined;
}

/**
 * Decide whether to accept an incoming WebSocket handshake. Pure mirror of the
 * closure previously inlined in `index.ts`; see the module doc for the layered
 * policy. Returns `true` to accept, `false` to reject.
 *
 * Token sources, in priority order:
 *  1. `Cookie: ws_token=…` (browser clients that went through `/ws-auth`)
 *  2. `?token=…` URL query param (non-browser clients: curl, scripts)
 *
 * Browser clients (with an `Origin` header) are restricted to the cookie path —
 * URL token is rejected for them, closing the C-598 query-string token
 * exposure class. Non-browser clients keep the URL-token fallback so curl
 * and tests continue to work.
 */
export function verifyClient(input: VerifyClientInput): boolean {
  const {
    origin,
    url,
    hostHeader,
    remoteAddress,
    cookieHeader,
    wsHost,
    expectedToken,
    requireToken,
    allowedHostnames,
    allowBrowserUrlToken,
    allowCrossPortLoopbackCookie,
  } = input;
  const urlTokenOk = tokenMatches(extractToken(url ?? ''), expectedToken);
  const cookieTokenOk = tokenMatches(extractTokenFromCookie(cookieHeader), expectedToken);

  // DNS-rebinding guard runs first on a loopback bind — independent of token
  // and Origin. Blocks a rebound attacker page (Host = attacker domain) even
  // though the TCP peer is 127.0.0.1.
  if (!hostHeaderOk({ hostHeader, wsHost, allowedHostnames })) return false;

  if (!origin) {
    // Non-browser clients (curl, scripts, automation) must always present a
    // token. The URL `?token=` path stays valid here for ergonomics — they have
    // no cookie jar — and query-string exposure (C-598) is a browser history /
    // proxy-log concern that does not apply to them.
    //
    // WS-005: this branch previously admitted ANY tokenless client on a loopback
    // bind, so every process on the machine could open a socket and drive the
    // agent — reaching `terminal.create` → node-pty, `mcp.add` → spawn, and
    // `prefs.update {yolo:true}`. The compatibility trust boundary only denies
    // `risk:'critical'`, and those call sites declare `elevated`/`high`, so
    // connection-level auth is the control that has to hold. A token always
    // exists (`resolveAuthToken` generates one when unconfigured) and is printed
    // in the server's access URL, so no legitimate client is left without one.
    const remoteIp = remoteAddress ?? '';
    const isRemoteLoopback = remoteIp === '127.0.0.1' || remoteIp === '::1';
    if (!isRemoteLoopback && isWildcardBind(wsHost) && !urlTokenOk && !cookieTokenOk) return false;
    return urlTokenOk || cookieTokenOk;
  }
  try {
    const parsedOrigin = parseHttpOrigin(origin);
    if (!parsedOrigin) return false;
    const { hostname: originHostname } = parsedOrigin;
    // Loopback browser origins: allow without token only if the origin is
    // explicitly http://localhost or http://127.0.0.1 (defense-in-depth).
    // Reject file://, data://, and other schemes even on loopback.
    if (isLoopbackHostname(originHostname)) {
      // The origin must be this exact server (scheme + loopback host + port),
      // not merely "some loopback origin" (WS-003). The matching pair IS the
      // tokenless bootstrap (module doc, layer 3); the port comparison is what
      // keeps that bootstrap scoped to THIS server rather than to every
      // localhost process. The pair check is a PRECONDITION, not an
      // alternative to the cookie, because neither half alone is sufficient:
      //
      //  - Origin alone: a non-browser client controls both `Origin` and
      //    `Host`, so a forged matching pair must not WIDEN the bootstrap
      //    beyond same-origin. WS-005 required a token on the no-Origin branch
      //    for exactly this reason; the cross-port branch below therefore
      //    still demands the cookie, and only behind an explicit opt-in.
      //  - Cookie alone: cookies are keyed by host, not port, and SameSite
      //    computes *site* without the port — so a page on any other localhost
      //    port carries `ws_token` here automatically. Letting the cookie
      //    short-circuit the port comparison reopened the exact cross-origin
      //    hole the port comparison exists to close.
      //
      // The tokenless same-origin accept is the documented local-process trust
      // assumption (module doc, layer 3): a browser's Origin reflects the page
      // that loaded, the Host-header guard blocks cross-site pages, and any
      // local process could forge both headers anyway — the same peer the
      // URL-token fallback already trusts on the no-Origin branch.
      //
      // The one exception is the Vite dev loop, where the app and the WS server
      // cannot share a port. That is an explicit opt-in, never a default —
      // see `allowCrossPortLoopbackCookie`.
      //
      // Scope: this governs the *tokenless loopback-bind* branch only. When a
      // token is genuinely required (`requireToken`, or a public/wildcard bind
      // reached through a tunnel) the cookie is the intended credential and the
      // app is legitimately served from another origin, so the port comparison
      // does not apply there.
      if (requireToken || !isLoopbackBind(wsHost)) {
        return (
          cookieTokenOk &&
          (originMatchesHost(origin, hostHeader) ||
            (Boolean(allowCrossPortLoopbackCookie) && isLoopbackHostHeader(hostHeader)))
        );
      }
      if (!isTrustedLoopbackOrigin(origin, hostHeader)) {
        return (
          Boolean(allowCrossPortLoopbackCookie) && cookieTokenOk && isLoopbackHostHeader(hostHeader)
        );
      }
      return true;
    }
    // Non-loopback browser origins normally authenticate via the HttpOnly cookie
    // set by `/ws-auth`, but cookies are not port-bound and SameSite does not
    // enforce same-origin. Bind cookie auth to the exact request authority so a
    // sibling host/port cannot drive this control plane through CSWSH. When an
    // operator supplies a separate public WS URL, the cookie may not cross
    // hostnames, so the explicit allowlisted URL-token path remains available.
    return (
      (cookieTokenOk && originMatchesHost(origin, hostHeader)) ||
      (Boolean(allowBrowserUrlToken) &&
        urlTokenOk &&
        allowedHostname(originHostname, allowedHostnames))
    );
  } catch {
    return false;
  }
}
