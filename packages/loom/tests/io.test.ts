import { writeFileSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { FetchHttpClient } from '../src/shell/http-client.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

let server: http.Server;
let port = 0;
beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url === '/json') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            method: req.method,
            got: body ? JSON.parse(body) : null,
            auth: req.headers['authorization'] ?? null,
          }),
        );
      });
      return;
    }
    if (req.url === '/redirect') {
      res.writeHead(302, { location: 'http://example.invalid/' });
      res.end();
      return;
    }
    if (req.url === '/big') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('x'.repeat(1_500_000));
      return;
    }
    res.writeHead(404);
    res.end('nope');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

const signal = () => new AbortController().signal;

function run(text: string, extra: Parameters<typeof engineFor>[3] = {}) {
  const engine = engineFor(box, new FakeAgent(() => done('')), fakeShell(() => exit(0)).runner, {
    http: new FetchHttpClient(async () => undefined),
    ...extra,
  });
  return engine.start(
    { pipeline: { text: `loom: 1\nid: io\n${text}`, label: 'io' }, inputs: {} },
    signal(),
  );
}

describe('http nodes', () => {
  it('sends JSON, parses the reply and only reaches allowed hosts', async () => {
    const outcome = await run(`nodes:
  call:
    type: http
    url: "http://127.0.0.1:${port}/json"
    method: post
    headers: { authorization: "Bearer {{ 'abc' }}" }
    body: { n: 2 }
    allowHosts: [127.0.0.1]
    allowPrivate: true
`);
    expect(outcome.status).toBe('success');
    const out = outcome.state.nodes['call']?.output as {
      status: number;
      json: Record<string, unknown>;
    };
    expect(out.status).toBe(200);
    expect(out.json).toEqual({ method: 'POST', got: { n: 2 }, auth: 'Bearer abc' });
  });

  it('refuses hosts outside allowHosts, odd protocols and URL credentials', async () => {
    for (const [url, message] of [
      [`http://localhost:${port}/json`, /not in allowHosts/],
      ['ftp://127.0.0.1/x', /only http and https/],
      [`http://u:p@127.0.0.1:${port}/json`, /credentials in the URL/],
    ] as const) {
      const outcome = await run(
        `nodes:\n  call: { type: http, url: "${url}", allowHosts: [127.0.0.1], allowPrivate: true }\n`,
      );
      expect(outcome.status).toBe('failure');
      expect(outcome.error?.message).toMatch(message);
    }
  });

  it('applies the private-address guard unless the node opts out', async () => {
    const outcome = await run(
      `nodes:\n  call: { type: http, url: "http://127.0.0.1:${port}/json", allowHosts: [127.0.0.1] }\n`,
      {
        http: new FetchHttpClient(async (host) => {
          throw new Error(`${host} is private`);
        }),
      },
    );
    expect(outcome.error?.message).toMatch(/127\.0\.0\.1 is private/);
  });

  it('does not follow redirects, caps bodies, and matches wildcard hosts', async () => {
    const redirect = await run(`nodes:
  call: { type: http, url: "http://127.0.0.1:${port}/redirect", allowHosts: ["127.0.0.1"], allowPrivate: true, onError: continue }
`);
    expect((redirect.state.nodes['call']?.output as { status: number } | undefined)?.status).toBe(
      302,
    );
    expect(redirect.state.nodes['call']?.error?.kind).toBe('http');
    const big = await run(
      `nodes:\n  call: { type: http, url: "http://127.0.0.1:${port}/big", allowHosts: [127.0.0.1], allowPrivate: true }\n`,
    );
    const out = big.state.nodes['call']?.output as { body: string; truncated: boolean };
    expect(out.truncated).toBe(true);
    expect(out.body.length).toBe(1024 * 1024);
    const wildcard = await run(
      `nodes:\n  call: { type: http, url: "https://api.example.invalid/x", allowHosts: ["*.example.invalid"], timeoutMs: 2000 }\n`,
    );
    expect(wildcard.error?.message).not.toMatch(/not in allowHosts/);
  }, 30_000);
});

describe('wait and notify nodes', () => {
  it('waits for a delay and for a file, and times out', async () => {
    const ms = await run('nodes:\n  w: { type: wait, ms: "{{ 20 }}" }\n');
    expect(ms.status).toBe('success');
    setTimeout(() => writeFileSync(path.join(box.projectRoot, 'ready.flag'), ''), 300);
    const { mkdirSync } = await import('node:fs');
    mkdirSync(box.projectRoot, { recursive: true });
    const file = await run(
      'nodes:\n  w: { type: wait, untilFile: ready.flag, timeoutMs: 10000 }\n',
    );
    expect(file.status).toBe('success');
    const late = await run(
      'nodes:\n  w: { type: wait, untilFile: never.flag, timeoutMs: 50, onError: continue }\n',
    );
    expect(late.state.nodes['w']?.error?.kind).toBe('timeout');
  }, 30_000);

  it('delivers notify text through the host and fails without one', async () => {
    const sent: string[] = [];
    const ok = await run('nodes:\n  n: { type: notify, text: "built {{ 1 + 1 }}" }\n', {
      notifier: { notify: async (channel, text) => void sent.push(`${channel}:${text}`) },
    });
    expect(ok.status).toBe('success');
    expect(sent).toEqual(['run:built 2']);
    const none = await run('nodes:\n  n: { type: notify, text: hi }\n');
    expect(none.error?.message).toMatch(/cannot deliver notify/);
  });
});
