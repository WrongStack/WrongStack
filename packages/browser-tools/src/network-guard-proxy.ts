import * as http from 'node:http';
import * as net from 'node:net';
import type { Duplex } from 'node:stream';
import { WRONGSTACK_SERVER_HEADER } from '@wrongstack/primitives';
import type { BrowserDnsLookup, BrowserResolvedTarget } from './security.js';
import { resolvePinnedBrowserTarget } from './security.js';

interface BrowserNetworkGuardProxyOptions {
  allowPrivateHosts?: boolean | undefined;
  allowedPrivateOrigins?: readonly string[] | undefined;
  lookup?: BrowserDnsLookup | undefined;
  connectTimeoutMs?: number | undefined;
}

/** How long a probed choice between several validated addresses is reused. */
const REACHABLE_ADDRESS_TTL_MS = 30_000;

/** Local HTTP proxy that pins every browser socket to its validated DNS answer. */
export class BrowserNetworkGuardProxy {
  private readonly server: http.Server;
  private readonly sockets = new Set<net.Socket>();
  private readonly reachable = new Map<
    string,
    { address: string; family: 4 | 6; expiresAt: number }
  >();
  /**
   * Authorities that answered as WrongStack's own interface. A tunnel cannot be
   * read, but the interface takes a socket only from a page of its own origin,
   * and the answer to that page was seen here first.
   */
  private readonly ownInterfaces = new Set<string>();
  private startPromise?: Promise<string> | undefined;
  private cancelStart?: (() => void) | undefined;
  private closeOnLateListen?: (() => void) | undefined;
  private url?: string | undefined;

  constructor(private readonly options: BrowserNetworkGuardProxyOptions = {}) {
    this.server = http.createServer((request, response) => {
      void this.forwardHttp(request, response);
    });
    this.server.on('connect', (request, socket, head) => {
      void this.forwardConnect(request, socket, head);
    });
    this.server.on('upgrade', (request, socket, head) => {
      void this.forwardUpgrade(request, socket, head);
    });
    this.server.on('connection', (socket) => {
      this.sockets.add(socket);
      socket.once('close', () => this.sockets.delete(socket));
      // Browsers routinely abort speculative/idle connections. On Windows
      // that can surface as an asynchronous ECONNABORTED from a pipe write.
      // A Server's `clientError` event only covers HTTP parser failures; once
      // a socket becomes a CONNECT/WebSocket tunnel, an unhandled socket
      // `error` would otherwise terminate the entire host process.
      socket.on('error', () => {
        socket.destroy();
      });
    });
    this.server.on('clientError', (_error, socket) => {
      socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    });
  }

  async start(): Promise<string> {
    if (this.url) return this.url;
    if (this.startPromise) return this.startPromise;
    if (this.closeOnLateListen) {
      this.server.off('listening', this.closeOnLateListen);
      this.closeOnLateListen = undefined;
    }
    this.startPromise = new Promise<string>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        this.server.off('error', onError);
        this.server.off('listening', onListening);
        this.cancelStart = undefined;
      };
      const onError = (error: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const onListening = () => {
        if (settled) return;
        settled = true;
        cleanup();
        const address = this.server.address();
        if (!address || typeof address === 'string') {
          reject(new Error('browser: network guard proxy failed to bind'));
          return;
        }
        this.url = `http://127.0.0.1:${address.port}`;
        resolve(this.url);
      };
      this.cancelStart = () => {
        if (settled) return;
        settled = true;
        cleanup();
        if (!this.server.listening) {
          this.closeOnLateListen = () => {
            this.closeOnLateListen = undefined;
            this.server.close();
          };
          this.server.once('listening', this.closeOnLateListen);
        }
        reject(new Error('browser: network guard proxy closed while starting'));
      };
      this.server.once('error', onError);
      this.server.once('listening', onListening);
      this.server.listen(0, '127.0.0.1');
    }).finally(() => {
      this.startPromise = undefined;
    });
    return this.startPromise;
  }

  async close(): Promise<void> {
    this.cancelStart?.();
    this.url = undefined;
    this.reachable.clear();
    this.ownInterfaces.clear();
    for (const socket of this.sockets) socket.destroy();
    this.sockets.clear();
    if (!this.server.listening) return;
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private async forwardHttp(
    request: http.IncomingMessage,
    response: http.ServerResponse,
  ): Promise<void> {
    // Tie the upstream to the browser side, as CONNECT and upgrade do. The
    // request's `aborted` event never fires once a GET has been read, so a
    // browser leaving an SSE / long-poll body left the upstream open for the
    // proxy's lifetime. Registered before resolution: a browser that leaves
    // while DNS and the candidate probe run must not get a dial at all.
    let dialed: http.ClientRequest | undefined;
    let browserGone = false;
    response.once('close', () => {
      if (response.writableFinished) return;
      browserGone = true;
      dialed?.destroy();
    });
    try {
      const target = await this.resolve(request.url ?? '');
      if (browserGone) return;
      if (target.url.protocol !== 'http:') throw new Error('browser: HTTPS must use CONNECT');
      // A read may ask again, since the port can belong to another server now.
      if (request.method !== 'GET' && request.method !== 'HEAD') this.assertNotOwn(target);
      const headers = sanitizeHeaders(request.headers);
      headers.host = target.url.host;
      const upstream = http.request({
        host: target.address,
        family: target.family,
        port: Number(target.url.port || 80),
        method: request.method,
        path: `${target.url.pathname}${target.url.search}`,
        headers,
        agent: false,
      });
      dialed = upstream;
      upstream.setTimeout(this.options.connectTimeoutMs ?? 30_000, () => {
        upstream.destroy(new Error('browser: upstream connection timed out'));
      });
      upstream.on('response', (upstreamResponse) => {
        // The timeout above bounds the wait for the response head; a body may
        // legitimately stay idle for longer (SSE, long polls).
        upstream.setTimeout(0);
        if (this.isOwnAnswer(target, upstreamResponse)) {
          upstreamResponse.destroy();
          writeProxyError(response, 403, policyBlockMessage(ownInterfaceError(target.url)));
          return;
        }
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          sanitizeHeaders(upstreamResponse.headers),
        );
        upstreamResponse.pipe(response);
        // pipe() only ends `response` on a clean `end`. An upstream that drops
        // mid-body would otherwise leave the browser waiting on it forever.
        upstreamResponse.once('close', () => {
          if (!upstreamResponse.complete) response.destroy();
        });
      });
      upstream.on('error', () => writeProxyError(response, 502, 'Bad Gateway'));
      request.on('aborted', () => upstream.destroy());
      request.pipe(upstream);
    } catch (error) {
      writeProxyError(response, 403, policyBlockMessage(error));
    }
  }

  private async forwardConnect(
    request: http.IncomingMessage,
    client: Duplex,
    head: Buffer,
  ): Promise<void> {
    try {
      const authority = request.url ?? '';
      const target = await this.resolve(`https://${authority}`);
      this.assertNotOwn(target);
      // The browser may have dropped the socket while DNS and the candidate
      // probe ran. Its `close` has already fired, so the listener below would
      // never tear down a tunnel dialled now.
      if (client.destroyed) return;
      const upstream = net.connect({
        host: target.address,
        family: target.family,
        port: Number(target.url.port || 443),
      });
      upstream.setTimeout(this.options.connectTimeoutMs ?? 30_000, () => upstream.destroy());
      const onConnectError = () => {
        client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      };
      upstream.once('error', onConnectError);
      upstream.once('connect', () => {
        upstream.off('error', onConnectError);
        // The timeout bounds connecting only; an established tunnel (https,
        // wss) is allowed to sit idle.
        upstream.setTimeout(0);
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        if (head.length > 0) upstream.write(head);
        pipeDuplexPair(upstream, client);
      });
      client.once('close', () => upstream.destroy());
    } catch (error) {
      client.end(rawForbiddenResponse(policyBlockMessage(error)));
    }
  }

  private async forwardUpgrade(
    request: http.IncomingMessage,
    client: Duplex,
    head: Buffer,
  ): Promise<void> {
    let upstream: http.ClientRequest | undefined;
    try {
      const rawUrl = request.url ?? '';
      // RFC 6455 handshakes carry an HTTP URI or an origin-form path, even
      // when the WebSocket's public URL uses ws:. Keep legacy ws: callers too.
      const websocketUrl = rawUrl.startsWith('/')
        ? new URL(rawUrl, `http://${request.headers.host ?? ''}`)
        : new URL(rawUrl);
      if (websocketUrl.protocol !== 'ws:' && websocketUrl.protocol !== 'http:') {
        throw new Error('browser: only plain ws upgrades are handled by the HTTP proxy');
      }
      websocketUrl.protocol = 'http:';
      const target = await this.resolve(websocketUrl.toString());
      this.assertNotOwn(target);
      // Same as CONNECT: a browser socket closed during resolution never fires
      // the `close` listener registered below.
      if (client.destroyed) return;
      const headers = sanitizeHeaders(request.headers, true);
      headers.host = target.url.host;
      upstream = http.request({
        host: target.address,
        family: target.family,
        port: Number(target.url.port || 80),
        method: request.method,
        path: `${target.url.pathname}${target.url.search}`,
        headers,
        agent: false,
      });
      upstream.setTimeout(this.options.connectTimeoutMs ?? 30_000, () => {
        upstream?.destroy(new Error('browser: upstream connection timed out'));
      });
      upstream.once('upgrade', (response, upstreamSocket, upstreamHead) => {
        upstream?.setTimeout(0);
        if (this.isOwnAnswer(target, response)) {
          upstreamSocket.destroy();
          client.end(rawForbiddenResponse(policyBlockMessage(ownInterfaceError(target.url))));
          return;
        }
        writeRawResponseHead(client, response);
        if (head.length > 0) upstreamSocket.write(head);
        if (upstreamHead.length > 0) client.write(upstreamHead);
        pipeDuplexPair(upstreamSocket, client);
        client.once('close', () => upstreamSocket.destroy());
      });
      upstream.once('response', (response) => {
        upstream?.setTimeout(0);
        if (this.isOwnAnswer(target, response)) {
          response.destroy();
          client.end(rawForbiddenResponse(policyBlockMessage(ownInterfaceError(target.url))));
          return;
        }
        writeRawResponseHead(client, response);
        response.once('error', () => client.destroy());
        response.pipe(client);
      });
      upstream.once('error', () => {
        client.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n');
      });
      client.once('close', () => upstream?.destroy());
      upstream.end();
    } catch (error) {
      upstream?.destroy();
      client.end(rawForbiddenResponse(policyBlockMessage(error)));
    }
  }

  private isOwnAnswer(target: BrowserResolvedTarget, response: http.IncomingMessage): boolean {
    const own = response.headers[WRONGSTACK_SERVER_HEADER] !== undefined;
    const key = endpointOf(target);
    if (own) this.ownInterfaces.add(key);
    else this.ownInterfaces.delete(key);
    return own;
  }

  private assertNotOwn(target: BrowserResolvedTarget): void {
    if (this.ownInterfaces.has(endpointOf(target))) throw ownInterfaceError(target.url);
  }

  private async resolve(rawUrl: string): Promise<BrowserResolvedTarget> {
    const target = await resolvePinnedBrowserTarget(rawUrl, {
      allowPrivateHosts: this.options.allowPrivateHosts,
      allowedPrivateOrigins: this.options.allowedPrivateOrigins,
      lookup: this.options.lookup,
    });
    if (target.candidates.length < 2) return target;
    const chosen = await this.reachableCandidate(target);
    return { ...target, address: chosen.address, family: chosen.family };
  }

  /**
   * Pick the first validated address that accepts a TCP connection. Dialling
   * only the first answer left `localhost` dead on Windows whenever the dev
   * server listened on 127.0.0.1 but the resolver answered ::1 first. All
   * candidates are probed at once (a refused loopback port can take ~2 s on
   * Windows) and the winner is cached briefly per host and port. When none
   * answers, the first one is used and the real request reports the failure.
   */
  private async reachableCandidate(
    target: BrowserResolvedTarget,
  ): Promise<{ address: string; family: 4 | 6 }> {
    const port = Number(target.url.port || (target.url.protocol === 'https:' ? 443 : 80));
    const key = `${target.url.hostname}|${port}|${target.candidates.map((c) => c.address).join(',')}`;
    const cached = this.reachable.get(key);
    if (cached && cached.expiresAt > Date.now()) return cached;
    const first = target.candidates[0]!;
    const timeoutMs = this.options.connectTimeoutMs ?? 30_000;
    const winner = await new Promise<{ address: string; family: 4 | 6 } | undefined>((resolve) => {
      let pending = target.candidates.length;
      const probes: net.Socket[] = [];
      const settle = (value: { address: string; family: 4 | 6 } | undefined) => {
        for (const probe of probes) probe.destroy();
        resolve(value);
      };
      for (const candidate of target.candidates) {
        const probe = net.connect({ host: candidate.address, family: candidate.family, port });
        probes.push(probe);
        probe.setTimeout(timeoutMs, () => probe.destroy(new Error('probe timeout')));
        probe.once('connect', () => settle(candidate));
        // `on`, not `once`: a second error on a probe must never go unhandled
        // and take the host process down with it.
        let failed = false;
        probe.on('error', () => {
          if (failed) return;
          failed = true;
          pending -= 1;
          if (pending === 0) settle(undefined);
        });
      }
    });
    if (!winner) return first;
    this.reachable.set(key, { ...winner, expiresAt: Date.now() + REACHABLE_ADDRESS_TTL_MS });
    return winner;
  }
}

function canonicalAddress(address: string): string {
  const lower = address.trim().toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  return mapped ? mapped[1]! : lower;
}

/** Resolved IP and effective port; hostname aliases to the same server share one key. */
function endpointOf(target: BrowserResolvedTarget): string {
  const port = target.url.port || (target.url.protocol === 'https:' ? '443' : '80');
  return `${canonicalAddress(target.address)}:${port}`;
}

function ownInterfaceError(url: URL): Error {
  return new Error(
    `browser: ${url.host} is WrongStack's own interface, which is for the person and not for an agent`,
  );
}

/**
 * Couple both directions of a raw tunnel. `pipe()` deliberately does not
 * forward stream errors, so each destination needs its own listener before
 * either side can write. Destroying the peer also stops the opposite pipe and
 * prevents a disconnected browser socket from accumulating more writes.
 */
function pipeDuplexPair(left: Duplex, right: Duplex): void {
  left.on('error', () => right.destroy());
  right.on('error', () => left.destroy());
  left.pipe(right);
  right.pipe(left);
}

function sanitizeHeaders(
  headers: http.IncomingHttpHeaders,
  preserveUpgrade = false,
): http.OutgoingHttpHeaders {
  const sanitized: http.OutgoingHttpHeaders = { ...headers };
  delete sanitized['proxy-authorization'];
  delete sanitized['proxy-connection'];
  if (!preserveUpgrade) delete sanitized.connection;
  return sanitized;
}

function writeRawResponseHead(client: Duplex, response: http.IncomingMessage): void {
  const status = response.statusCode ?? 502;
  const statusText = response.statusMessage ?? 'Bad Gateway';
  const lines = [`HTTP/1.1 ${status} ${statusText}`];
  for (let index = 0; index < response.rawHeaders.length; index += 2) {
    lines.push(`${response.rawHeaders[index]}: ${response.rawHeaders[index + 1]}`);
  }
  client.write(`${lines.join('\r\n')}\r\n\r\n`);
}

function writeProxyError(response: http.ServerResponse, status: number, message: string): void {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, { 'content-type': 'text/plain', connection: 'close' });
  response.end(message);
}

/**
 * Carry the guard's precise refusal reason (from security.ts assertions, e.g.
 * `browser: blocked private/loopback address "127.0.0.1"`) into the response
 * body so callers can see WHY the policy fired, while keeping the stable
 * "Blocked by browser network policy" prefix as the machine-greppable marker.
 */
function policyBlockMessage(error: unknown): string {
  const reason = error instanceof Error ? error.message : String(error);
  return reason
    ? `Blocked by browser network policy: ${reason}`
    : 'Blocked by browser network policy';
}

/** Raw 403 for CONNECT/upgrade sockets that never got an http.ServerResponse. */
function rawForbiddenResponse(message: string): string {
  return (
    'HTTP/1.1 403 Forbidden\r\n' +
    'Content-Type: text/plain\r\n' +
    `Content-Length: ${Buffer.byteLength(message)}\r\n` +
    'Connection: close\r\n\r\n' +
    message
  );
}
