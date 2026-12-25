import * as dns from 'node:dns/promises';
import * as net from 'node:net';
import {
  isLoopbackHostname,
  isPrivateOriginApproved,
  networkAllowHint,
} from '@wrongstack/browser-tools/security';
import { FetchError, ToolValidationError } from '@wrongstack/contracts/types';
import { isPrivateIPv4, isPrivateIPv6 } from '@wrongstack/core/utils';
import { WRONGSTACK_SERVER_HEADER } from '@wrongstack/primitives';
import type { Agent } from 'undici';

/**
 * SSRF guard machinery shared by the `fetch` and `search` tools. Split out of
 * fetch.ts so entries that only need `guardedFetch` (search) don't bundle the
 * whole fetch tool. Everything here is security-critical: the pinned undici
 * dispatcher performs the SINGLE DNS resolution the TCP connection uses, so
 * there is no DNS-rebinding TOCTOU between validation and connect.
 */

const nativeGlobalFetch = globalThis.fetch;

export const ALLOW_PRIVATE = process.env['WRONGSTACK_FETCH_ALLOW_PRIVATE'] === '1';
/* v8 ignore next 8 -- module-load-time opt-in warning; gated on an env var not set during tests. */
if (ALLOW_PRIVATE && !process.env['CI']) {
  console.warn(
    '[WrongStack] WARNING: WRONGSTACK_FETCH_ALLOW_PRIVATE=1 is active —\n' +
      '  fetch tool can now access private IPs (10.x, 192.168.x, 169.254.x),\n' +
      '  cloud metadata endpoints, and plaintext HTTP. Use only on isolated networks.',
  );
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address?: string | Array<{ address: string | undefined; family: number }>,
  family?: number | undefined,
) => void;

/**
 * DNS lookup used by the undici dispatcher below. It performs the SINGLE name
 * resolution that the TCP connection actually uses, and rejects if any
 * resolved address is private/loopback/link-local. Because the connection
 * reuses exactly this result, there is no DNS-rebinding TOCTOU window between
 * the security check and the connect — closing the gap the old code documented
 * (validate with one dns.lookup, then let fetch re-resolve independently).
 * TLS still validates the certificate against the hostname (SNI is set by
 * undici from the URL), so pinning the IP does not weaken cert checking.
 */
export function guardedLookup(
  hostname: string,
  options: { all?: boolean | undefined; family?: number | undefined },
  callback: LookupCallback,
): void {
  lookupPinned(hostname, options, callback, ALLOW_PRIVATE);
}

/**
 * `true` admits any resolved address (an exact approved origin, or
 * WRONGSTACK_FETCH_ALLOW_PRIVATE); `'loopback'` admits only loopback answers.
 * The loopback allowance approves `*.localhost` by NAME, so without that check
 * a resolver answering with a LAN, link-local or metadata address was fetched.
 */
function lookupPinned(
  hostname: string,
  options: { all?: boolean | undefined; family?: number | undefined },
  callback: LookupCallback,
  allowPrivate: boolean | 'loopback',
): void {
  dns
    .lookup(hostname, { all: true })
    .then((records) => {
      const family = options?.family;
      const byFamily =
        family === 4 || family === 6 ? records.filter((r) => r.family === family) : records;
      const list = byFamily.length > 0 ? byFamily : records;
      if (allowPrivate === 'loopback') {
        const outside = list.find((r) => !isLoopbackHostname(r.address));
        if (outside) {
          callback(
            Object.assign(
              new Error(
                `fetch: "${hostname}" resolved to non-loopback address ${outside.address}, which the loopback allowance does not cover`,
              ),
              { code: 'EAI_FAIL' },
            ),
          );
          return;
        }
      } else if (!allowPrivate) {
        for (const r of list) {
          const bad = r.family === 4 ? isPrivateIPv4(r.address) : isPrivateIPv6(r.address);
          if (bad) {
            callback(
              Object.assign(new Error(`fetch: resolved to private address ${r.address}`), {
                code: 'EAI_FAIL',
              }),
            );
            return;
          }
        }
      }
      if (options?.all) {
        callback(
          null,
          list.map((r) => ({ address: r.address, family: r.family })),
        );
        return;
      }
      const first = list.at(0);
      if (!first) {
        callback(
          Object.assign(new Error(`fetch: no address for ${hostname}`), { code: 'ENOTFOUND' }),
        );
        return;
      }
      callback(null, first.address, first.family);
    })
    .catch((err) => callback(err as NodeJS.ErrnoException));
}

// Reused across requests; guardedLookup re-validates on every new connection,
// so connection pooling is safe. Literal-IP targets bypass lookup entirely and
// are caught by assertNotPrivate's pre-check instead.
// Destroyed on process exit so long-running processes (eternal autonomy,
// MCP server mode) don't let the connection pool grow unboundedly.
/**
 * `undici` is loaded on first guarded fetch, not at import time.
 *
 * Importing the package costs ~85 ms, and `@wrongstack/tools` re-exports the
 * fetch and search tools from its barrel — so every process that merely loaded
 * tools (CLI, TUI, webui-server, and the techstack/runtime packages that depend
 * on them) paid for a network stack it usually never used.
 *
 * Nothing about the SSRF guarantees changes: the pinned Agent still performs the
 * single DNS resolution the dial uses, and it is still paired with the package's
 * own `fetch` (Node's global fetch rejects a foreign dispatcher ABI). Only the
 * moment the module is materialized moves.
 *
 * The load lives inside the two helpers rather than in a caller-side preamble:
 * an "await this first" ordering rule is invisible at the call site, and the
 * one caller that reaches a helper directly would dial unpinned or throw.
 */
let undiciModule: typeof import('undici') | undefined;
let undiciLoad: Promise<typeof import('undici')> | undefined;
async function ensureUndici(): Promise<typeof import('undici')> {
  if (undiciModule) return undiciModule;
  // Use the installed package, not Bun's dispatcher-incompatible bare-name shim.
  undiciLoad ??= import('undici/index.js');
  undiciModule = await undiciLoad;
  return undiciModule;
}

let pinnedAgent: Agent | undefined;
let approvedOriginAgent: Agent | undefined;
let loopbackOriginAgent: Agent | undefined;
async function getPinnedDispatcher(
  allowPrivateOrigin: boolean | 'loopback' = false,
): Promise<Agent> {
  const undici = await ensureUndici();
  if (allowPrivateOrigin === 'loopback') {
    loopbackOriginAgent ??= new undici.Agent({
      allowH2: false,
      connect: {
        lookup: ((host: string, opts: { all?: boolean; family?: number }, cb: LookupCallback) =>
          lookupPinned(host, opts, cb, 'loopback')) as never,
      },
    });
    return loopbackOriginAgent;
  }
  if (allowPrivateOrigin) {
    approvedOriginAgent ??= new undici.Agent({
      allowH2: false,
      connect: {
        lookup: ((host: string, opts: { all?: boolean; family?: number }, cb: LookupCallback) =>
          lookupPinned(host, opts, cb, true)) as never,
      },
    });
    return approvedOriginAgent;
  }
  if (!pinnedAgent) {
    // Undici 8 enables HTTP/2 negotiation by default. Its H2 stream can emit a
    // late, unhandled `error` after fetch already rejected when the peer closes
    // the TLS socket, terminating the whole WrongStack process. The fetch tool
    // does not need multiplexing, so retain the proven HTTP/1.1 transport while
    // preserving the pinned DNS lookup and connection pooling.
    pinnedAgent = new undici.Agent({
      allowH2: false,
      connect: { lookup: guardedLookup as never },
    });
  }
  return pinnedAgent;
}

async function dispatcherFetch(): Promise<typeof globalThis.fetch> {
  // Node's built-in global fetch is backed by its own bundled undici version.
  // Passing an Agent from the workspace's `undici` package to that different
  // dispatcher ABI fails on recent Node with:
  //   UND_ERR_INVALID_ARG: invalid onRequestStart method
  // Use the matching package fetch+Agent pair in real runs, but keep honoring
  // test/user fetch shims that replace globalThis.fetch after this module loads.
  if (globalThis.fetch !== nativeGlobalFetch) return globalThis.fetch;
  const undici = await ensureUndici();
  return undici.fetch as unknown as typeof globalThis.fetch;
}
// Clean up the global dispatcher on exit — undici Agents maintain connection
// pools and DNS caches that should be torn down in long-running processes.
// Guard against duplicate registration (module reload/HMR would otherwise
// accumulate listeners).
let _beforeExitRegistered = false;
if (!_beforeExitRegistered) {
  _beforeExitRegistered = true;
  /* v8 ignore next 4 -- process 'beforeExit' cleanup; not deterministically triggerable in-test. */
  process.on('beforeExit', () => {
    pinnedAgent?.destroy();
    pinnedAgent = undefined;
    approvedOriginAgent?.destroy();
    approvedOriginAgent = undefined;
    loopbackOriginAgent?.destroy();
    loopbackOriginAgent = undefined;
  });
}

/**
 * SSRF-guarded fetch with manual, per-hop-revalidated redirects, exported so
 * other builtin tools (e.g. `search`) get the same protections instead of a
 * weaker `redirect: 'follow'`. Every hop is re-checked against private/loopback
 * ranges and the connection is pinned to the validated IP via the undici
 * dispatcher (no DNS-rebinding TOCTOU). `headers` defaults to the plain `fetch`
 * tool's; callers may override (e.g. a browser User-Agent for search engines).
 */
export async function guardedFetch(
  url: string,
  maxRedirects: number,
  signal: AbortSignal,
  headers: Record<string, string> = {
    'user-agent': 'WrongStack/1.0 (+https://wrongstack.com)',
    accept: 'text/html,application/json;q=0.9,text/plain;q=0.8,*/*;q=0.1',
  },
  options: { allowedPrivateOrigins?: readonly string[] | undefined } = {},
): Promise<Response> {
  let redirectCount = 0;
  let currentUrl = url;
  for (;;) {
    // Re-validate every hop. A public host can 302 to 169.254.169.254 (cloud metadata),
    // or DNS can rebind between hops; checking only the initial URL is insufficient.
    const parsed = new URL(currentUrl);
    const approvedOrigin = isPrivateOriginApproved(parsed, options.allowedPrivateOrigins);
    // Hop 0 is the caller's own URL; calling it a "redirect" sent callers such
    // as read_url_content looking for a redirect that never happened.
    const target = redirectCount === 0 ? '' : 'redirect to ';
    if (parsed.username || parsed.password) {
      // Credentials embedded in URLs leak into logs, session transcripts, and
      // further redirect targets; reject them outright instead of forwarding
      // secrets. Mirrors the fetch tool's input-URL gate so every hop — and
      // every direct guardedFetch caller (search, read_url_content) — gets
      // the same protection, including Location headers an attacker controls.
      throw new ToolValidationError({
        message: `fetch: ${target}URLs with embedded credentials (user:pass@host) are not allowed`,
        field: 'url',
      });
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new ToolValidationError({
        message: `fetch: ${target}unsupported protocol "${parsed.protocol}"`,
        field: 'url',
      });
    }
    if (parsed.protocol === 'http:' && !ALLOW_PRIVATE && !approvedOrigin) {
      throw new ToolValidationError({
        message: `fetch: ${target}http:// blocked (HTTPS required by default). ${networkAllowHint(parsed)}`,
        field: 'url',
      });
    }
    if (!approvedOrigin) {
      await assertNotPrivate(parsed.hostname).catch((error: unknown) => {
        if (error instanceof Error)
          throw new ToolValidationError({
            message: `${error.message}. ${networkAllowHint(parsed)}`,
            field: 'url',
          });
        throw error;
      });
    }

    // The dispatcher pins the connection to the IP guardedLookup validated —
    // no independent re-resolution, so DNS rebinding can't swap in a private
    // address between check and connect. `dispatcher` is a runtime option of
    // Node's undici-backed global fetch but isn't in lib.dom's RequestInit, and
    // our undici Agent's type differs from the @types/node copy — hence the
    // cast. (Verified: global fetch invokes the Agent's custom lookup.)
    const init = {
      redirect: 'manual' as const,
      signal,
      headers,
      // An exact approved origin admits whatever its name resolves to; the
      // loopback allowance admits only loopback answers.
      dispatcher: await getPinnedDispatcher(
        approvedOrigin && !options.allowedPrivateOrigins?.includes(parsed.origin)
          ? 'loopback'
          : approvedOrigin,
      ),
    };
    const res = await (await dispatcherFetch())(currentUrl, init as never as RequestInit);
    if (res.headers.has(WRONGSTACK_SERVER_HEADER)) {
      await res.body?.cancel().catch(() => undefined);
      throw new ToolValidationError({
        message: `fetch: ${target}${parsed.origin} is WrongStack's own interface, which is for the person and not for an agent`,
        field: 'url',
      });
    }
    if (res.status < 300 || res.status > 399) {
      return res;
    }
    // Drain the redirect hop's body before following the next hop. An unread
    // body pins its pooled connection (and buffers the payload) for as long as
    // the response object lives — across a multi-hop chain that leaks one
    // socket per hop.
    try {
      await res.body?.cancel();
    } catch {
      // Body already consumed/closed — nothing to release.
    }
    redirectCount++;
    if (redirectCount > maxRedirects) {
      throw new FetchError({
        message: `fetch: exceeded ${maxRedirects} redirects`,
        status: res.status,
        context: { url: currentUrl, maxRedirects, redirectCount },
      });
    }
    const location = res.headers.get('location');
    if (!location) {
      throw new FetchError({
        message: 'fetch: redirect status with no location header',
        status: res.status,
        context: { url: currentUrl, redirectCount },
      });
    }
    currentUrl = new URL(location, currentUrl).toString();
  }
}

export async function assertNotPrivate(hostname: string): Promise<void> {
  if (ALLOW_PRIVATE) return;

  const host =
    hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;

  if (host === 'localhost' || host.endsWith('.localhost')) {
    throw new ToolValidationError({
      message: 'fetch: blocked localhost target',
      field: 'url',
    });
  }

  const ipVersion = net.isIP(host);
  if (ipVersion === 4) {
    if (isPrivateIPv4(host)) {
      throw new ToolValidationError({
        message: `fetch: blocked private/loopback address "${host}"`,
        field: 'url',
      });
    }
  } else if (ipVersion === 6) {
    if (isPrivateIPv6(host)) {
      throw new ToolValidationError({
        message: `fetch: blocked private/loopback address "${host}"`,
        field: 'url',
      });
    }
  } else {
    // Hostname — pre-flight check: resolve and reject if any record is private,
    // so we fail fast with a clear error before opening a socket. The
    // authoritative anti-rebinding control is guardedLookup on the pinned
    // undici dispatcher (see getPinnedDispatcher): it performs the single
    // resolution the connection actually uses, so there is no TOCTOU between
    // this check and the connect. Each redirect target is re-checked too.
    try {
      // Use dns.lookup for async hostname resolution (matches guardedLookup above).
      const records = await dns.lookup(host, { all: true });
      for (const r of records) {
        const bad = r.family === 4 ? isPrivateIPv4(r.address) : isPrivateIPv6(r.address);
        if (bad) {
          throw new ToolValidationError({
            message: `fetch: resolved to private address ${r.address}`,
            field: 'url',
          });
        }
      }
    } catch (err) {
      if (err instanceof ToolValidationError) throw err;
      // DNS failure — let fetch handle it
    }
  }
}
