import { afterEach, describe, expect, it } from 'vitest';
import { BaseHTTPTransport } from '../src/transport-base.js';

class TestRedirectTransport extends BaseHTTPTransport {
  constructor() {
    super(
      {
        name: 'audit-f3436',
        url: 'https://origin-a.example/mcp',
      },
      'TestRedirectTransport',
    );
  }

  protected override genId(): number {
    return 1;
  }

  connect(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    this.releasePinnedDispatcher();
    return Promise.resolve();
  }

  callTool(): Promise<never> {
    throw new Error('unused');
  }

  call(url: string, init: RequestInit): Promise<Response> {
    return this.fetchWithAuthorization(url, init);
  }
}

interface RecordedHop {
  url: string;
  method: string;
  headers: Headers;
  body: string | undefined;
}

const origFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = origFetch;
});

async function runRedirect(
  transport: TestRedirectTransport,
  status: number,
  location: string,
  init: RequestInit,
): Promise<RecordedHop[]> {
  const hops: RecordedHop[] = [];
  globalThis.fetch = (async (input: string | URL | Request, reqInit?: RequestInit) => {
    const url = typeof input === 'string' ? input : String(input);
    const headers = new Headers(reqInit?.headers);
    const body = typeof reqInit?.body === 'string' ? reqInit.body : undefined;
    hops.push({ url, method: reqInit?.method ?? 'GET', headers, body });
    if (hops.length === 1) {
      return new Response('', { status, headers: { location } });
    }
    return new Response('ok', { status: 200 });
  }) as typeof globalThis.fetch;
  const res = await transport.call('https://origin-a.example/mcp', init);
  await res.text();
  return hops;
}

describe('F3436: BaseHTTPTransport redirect credential & method handling', () => {
  it('converts POST to GET without body/content headers and strips credentials on cross-origin 303', async () => {
    const transport = new TestRedirectTransport();
    try {
      const hops = await runRedirect(transport, 303, 'https://origin-b.example/target', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer secret-token',
          'Proxy-Authorization': 'Basic proxy-secret',
          Cookie: 'sid=super-secret',
          'Mcp-Session-Id': 'sess-123',
          'Content-Type': 'application/json',
          'Content-Length': '7',
          'Content-Encoding': 'gzip',
          'Content-Language': 'en',
          'Content-Location': '/orig',
        },
        body: '{"x":1}',
      });
      expect(hops).toHaveLength(2);
      const second = hops[1]!;
      expect(second.method).toBe('GET');
      expect(second.body).toBeUndefined();
      for (const header of [
        'authorization',
        'proxy-authorization',
        'cookie',
        'mcp-session-id',
        'content-type',
        'content-length',
        'content-encoding',
        'content-language',
        'content-location',
      ]) {
        expect(second.headers.has(header)).toBe(false);
      }
    } finally {
      await transport.close();
    }
  });

  it('strips Cookie, Mcp-Session-Id, Authorization, and Proxy-Authorization on cross-origin 307 while preserving POST and body', async () => {
    const transport = new TestRedirectTransport();
    try {
      const hops = await runRedirect(transport, 307, 'https://origin-b.example/target', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer t',
          'Proxy-Authorization': 'Basic p',
          Cookie: 'c=1',
          'Mcp-Session-Id': 's=1',
          'Content-Type': 'application/json',
        },
        body: '{"y":2}',
      });
      const second = hops[1]!;
      expect(second.method).toBe('POST');
      expect(second.body).toBe('{"y":2}');
      expect(second.headers.get('content-type')).toBe('application/json');
      for (const header of ['authorization', 'proxy-authorization', 'cookie', 'mcp-session-id']) {
        expect(second.headers.has(header)).toBe(false);
      }
    } finally {
      await transport.close();
    }
  });

  it('converts POST to GET on same-origin 301/302 while preserving credentials, and preserves POST/body/credentials on same-origin 307', async () => {
    const transport = new TestRedirectTransport();
    try {
      for (const status of [301, 302]) {
        const hops = await runRedirect(transport, status, 'https://origin-a.example/next', {
          method: 'POST',
          headers: {
            Authorization: 'Bearer t',
            Cookie: 'c=1',
            'Mcp-Session-Id': 's=1',
            'Content-Type': 'application/json',
          },
          body: '{"z":3}',
        });
        const second = hops[1]!;
        expect(second.method).toBe('GET');
        expect(second.body).toBeUndefined();
        expect(second.headers.has('content-type')).toBe(false);
        expect(second.headers.get('authorization')).toBe('Bearer t');
        expect(second.headers.get('cookie')).toBe('c=1');
        expect(second.headers.get('mcp-session-id')).toBe('s=1');
      }

      const hops307 = await runRedirect(transport, 307, 'https://origin-a.example/next', {
        method: 'POST',
        headers: {
          Authorization: 'Bearer t',
          Cookie: 'c=1',
          'Mcp-Session-Id': 's=1',
          'Content-Type': 'application/json',
        },
        body: '{"k":4}',
      });
      const second307 = hops307[1]!;
      expect(second307.method).toBe('POST');
      expect(second307.body).toBe('{"k":4}');
      expect(second307.headers.get('authorization')).toBe('Bearer t');
      expect(second307.headers.get('cookie')).toBe('c=1');
      expect(second307.headers.get('mcp-session-id')).toBe('s=1');
    } finally {
      await transport.close();
    }
  });
});
