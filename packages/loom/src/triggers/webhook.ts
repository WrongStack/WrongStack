import { createHmac } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { timingSafeTokenEqual } from '@wrongstack/primitives';

/**
 * Loopback HTTP receiver for armed webhook triggers, modelled on Automation's
 * receiver (`runtime/src/automation/http.ts`): bound to 127.0.0.1, HMAC-SHA256
 * verification over the raw body, a delivery id that is accepted once, and a
 * body cap. Exposing it beyond the machine (a tunnel) is the user's choice.
 *
 * Signatures: GitHub sends `x-hub-signature-256` and `x-github-delivery`;
 * other senders use `x-loom-signature: sha256=<hex>` and `x-loom-delivery`.
 */

export interface WebhookRoute {
  key: string;
  path: string;
  secret: string;
  github: boolean;
  /** GitHub event names to accept (`x-github-event`); empty = all. */
  events: string[];
}

export interface WebhookDelivery {
  route: WebhookRoute;
  deliveryId: string;
  event: string | null;
  payload: unknown;
  headers: Record<string, string>;
}

const BODY_CAP = 1024 * 1024;
/** How long `close` waits for requests in progress before it drops them. */
const CLOSE_GRACE_MS = 1_000;

function signBody(secret: string, body: string | Buffer): string {
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

function verify(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header) return false;
  return timingSafeTokenEqual(header, signBody(secret, body));
}

export class WebhookServer {
  private server: http.Server | null = null;
  private routes = new Map<string, WebhookRoute>();

  constructor(
    private readonly onDelivery: (
      delivery: WebhookDelivery,
    ) => Promise<{ status: number; body: unknown }>,
  ) {}

  setRoutes(routes: readonly WebhookRoute[]): void {
    this.routes = new Map(routes.map((r) => [r.path, r]));
  }

  async listen(port: number): Promise<number> {
    this.server = http.createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve, reject) => {
      this.server?.once('error', reject);
      this.server?.listen(port, '127.0.0.1', () => resolve());
    });
    return (this.server.address() as AddressInfo).port;
  }

  async close(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (!server) return;
    // A sender that never finishes its request must not keep serve from stopping.
    const drop = setTimeout(() => server.closeAllConnections(), CLOSE_GRACE_MS);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    clearTimeout(drop);
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const route = this.routes.get((req.url ?? '').split('?')[0] ?? '');
    if (!route) return reply(404, { error: 'no armed webhook trigger at this path' });
    if (req.method !== 'POST') return reply(405, { error: 'POST only' });
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for await (const chunk of req) {
        size += (chunk as Buffer).length;
        if (size > BODY_CAP) return reply(413, { error: 'payload too large' });
        chunks.push(chunk as Buffer);
      }
    } catch {
      // The sender hung up before the body ended: nobody is left to answer.
      res.destroy();
      return;
    }
    const body = Buffer.concat(chunks);
    const header = (name: string) => {
      const v = req.headers[name];
      return Array.isArray(v) ? v[0] : v;
    };
    const signature = route.github ? header('x-hub-signature-256') : header('x-loom-signature');
    if (!verify(route.secret, body, signature)) return reply(401, { error: 'bad signature' });
    const deliveryId = route.github ? header('x-github-delivery') : header('x-loom-delivery');
    if (!deliveryId) return reply(400, { error: 'missing delivery id' });
    const event = route.github ? (header('x-github-event') ?? null) : null;
    if (route.github && route.events.length > 0 && (!event || !route.events.includes(event))) {
      return reply(202, { ignored: `event ${event ?? '(none)'} is not configured` });
    }
    let payload: unknown;
    try {
      payload = body.length ? JSON.parse(body.toString('utf8')) : null;
    } catch {
      return reply(400, { error: 'body is not JSON' });
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers[k] = v;
    try {
      const result = await this.onDelivery({ route, deliveryId, event, payload, headers });
      reply(result.status, result.body);
    } catch (err) {
      reply(500, { error: (err as Error).message });
    }
  }
}
