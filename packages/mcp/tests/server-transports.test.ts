import { EventEmitter } from 'node:events';
import { createServer, request } from 'node:http';
import { PassThrough } from 'node:stream';
import { describe, expect, it, vi } from 'vitest';
import { MCPServer, type MCPServerToolHost, serveHttp, serveStdio } from '../src/server.js';

function makeHost(overrides: Partial<MCPServerToolHost> = {}): MCPServerToolHost {
  return {
    listTools: () => [{ name: 'echo', description: 'echo back', inputSchema: { type: 'object' } }],
    callTool: async (name, args) => ({
      content: `${name}:${JSON.stringify(args)}`,
      isError: false,
    }),
    ...overrides,
  };
}

describe('serveStdio', () => {
  it('can attach to and immediately detach from the default process streams', async () => {
    const handle = serveStdio(new MCPServer({ host: makeHost() }));
    // The contract is that a repeat close is harmless AND that the transport
    // still finishes. Asserting neither meant a close() that threw on the
    // second call, or a `done` that never settled, looked identical to success
    // (the latter only via a suite timeout).
    expect(() => {
      handle.close();
      handle.close();
    }).not.toThrow();
    await expect(handle.done).resolves.toBeUndefined();
  });

  it('reads newline-delimited requests and writes responses', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const server = new MCPServer({ host: makeHost() });
    const handle = serveStdio(server, { stdin, stdout });

    const lines: string[] = [];
    stdout.on('data', (c: Buffer) => {
      for (const l of c.toString('utf8').split('\n')) if (l.trim()) lines.push(l);
    });

    stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })}\n`);
    // notification — should produce no output
    stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`);

    await vi.waitFor(() => expect(lines.length).toBe(2));
    handle.close();
    await handle.done;

    const ids = lines.map((l) => (JSON.parse(l) as { id: number }).id).sort();
    expect(ids).toEqual([1, 2]);
  });

  it('resolves done on stdin end', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const handle = serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout });
    stdin.end();
    await expect(handle.done).resolves.toBeUndefined();
  });

  it('done waits for in-flight writes to drain before resolving', async () => {
    // Hosts that simulate async work ensure a real response is queued in
    // writeChain when stdin ends. done must NOT resolve before that write
    // lands on stdout — otherwise callers that `await handle.done` could
    // close the process while the last response line is still buffered.
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    let responseArrived = false;
    const sawResponseLine = new Promise<void>((resolve) => {
      stdout.on('data', (c: Buffer) => {
        for (const l of c.toString('utf8').split('\n')) {
          if (!l.trim()) continue;
          responseArrived = true;
          resolve();
        }
      });
    });
    const host: MCPServerToolHost = {
      listTools: () => [],
      callTool: async () => {
        // Yield to the event loop so we deterministically schedule a write
        // *after* the next stdin 'end' event.
        await new Promise((r) => setTimeout(r, 5));
        return { content: 'late', isError: false };
      },
    };
    const handle = serveStdio(new MCPServer({ host }), { stdin, stdout });
    stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'any' } })}\n`,
    );
    stdin.end();
    await expect(handle.done).resolves.toBeUndefined();
    expect(responseArrived).toBe(true);
    await expect(sawResponseLine).resolves.toBeUndefined();
  });

  it('aborts when a single line exceeds the buffer cap (no newline)', async () => {
    // A misbehaving peer that streams bytes forever without `\n` would
    // otherwise balloon the line buffer. The server must detect the cap,
    // drop the unread tail, and resolve `done` cleanly.
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const handle = serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout });
    // 5 MB of 'a' with no newline. The internal cap is 4 MiB.
    stdin.write('a'.repeat(5 * 1024 * 1024));
    stdin.end();
    await expect(handle.done).resolves.toBeUndefined();
  });

  it('logs rejected message handlers and continues', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const server = new MCPServer({ host: makeHost() });
    vi.spyOn(server, 'handleMessage').mockRejectedValue(new Error('handler failed'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handle = serveStdio(server, { stdin, stdout });
    stdin.end('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');

    await vi.waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('handle_message_failed')),
    );
    await handle.done;
  });

  it('logs stdout write failures', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    vi.spyOn(stdout, 'write').mockImplementation(() => {
      throw new Error('write failed');
    });
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handle = serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout });
    stdin.end('{"jsonrpc":"2.0","id":1,"method":"ping"}\n');

    await vi.waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('stdout_write_failed')),
    );
    await handle.done;
  });

  it('ignores stream teardown failures after buffer overflow', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    vi.spyOn(stdin, 'pause').mockImplementation(() => {
      throw new Error('pause failed');
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const handle = serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout });
    const onData = stdin.listeners('data')[0] as (chunk: Buffer | string) => void;
    onData('a'.repeat(5 * 1024 * 1024));
    onData('ignored after overflow');
    await expect(handle.done).resolves.toBeUndefined();
  });

  it('skips blank stdio lines', async () => {
    const stdin = new PassThrough();
    stdin.setEncoding('utf8');
    const stdout = new PassThrough();
    let written = '';
    stdout.on('data', (c: Buffer) => {
      written += c.toString();
    });
    const handle = serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout });
    stdin.end('\n   \n');
    await handle.done;
    // Blank lines are skipped — not answered with a parse error.
    expect(written).toBe('');
  });

  it('supports readable streams without resume()', async () => {
    // A bare EventEmitter has no resume(): the point is that serveStdio feature-
    // detects it instead of calling it unconditionally. Attaching must not throw,
    // and the transport must still shut down cleanly.
    const stdin = new EventEmitter() as never as NodeJS.ReadableStream;
    expect(() =>
      serveStdio(new MCPServer({ host: makeHost() }), { stdin, stdout: new PassThrough() }),
    ).not.toThrow();

    const handle = serveStdio(new MCPServer({ host: makeHost() }), {
      stdin,
      stdout: new PassThrough(),
    });
    handle.close();
    await expect(handle.done).resolves.toBeUndefined();
  });

  it('discards an unterminated partial line on handle.close() while flushing split UTF-8 bytes on natural EOF', async () => {
    const callTool = vi.fn(async (_name: string, args: unknown) => ({
      content: JSON.stringify(args),
      isError: false,
    }));

    // 1. handle.close() with an unterminated line must NOT dispatch or emit a parse error
    const stdinClose = new PassThrough();
    const stdoutClose = new PassThrough();
    let closeOutput = '';
    stdoutClose.on('data', (c: Buffer) => {
      closeOutput += c.toString('utf8');
    });
    const handleClose = serveStdio(new MCPServer({ host: makeHost({ callTool }) }), {
      stdin: stdinClose,
      stdout: stdoutClose,
    });
    stdinClose.write('{"jsonrpc":"2.0","id":99,"method":"ping"'); // no trailing newline
    handleClose.close();
    await handleClose.done;
    expect(closeOutput).toBe('');

    // 2. Natural EOF flushes multi-byte UTF-8 split across chunks without a trailing newline
    const stdinEof = new PassThrough();
    const stdoutEof = new PassThrough();
    const eofLines: string[] = [];
    stdoutEof.on('data', (c: Buffer) => {
      for (const l of c.toString('utf8').split('\n')) if (l.trim()) eofLines.push(l);
    });
    const handleEof = serveStdio(new MCPServer({ host: makeHost({ callTool }) }), {
      stdin: stdinEof,
      stdout: stdoutEof,
    });
    const payloadBuf = Buffer.from(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'echo', arguments: { text: '🚀' } },
      }),
      'utf8',
    );
    const rocketIdx = payloadBuf.indexOf(Buffer.from('🚀', 'utf8'));
    stdinEof.write(payloadBuf.subarray(0, rocketIdx + 2));
    stdinEof.end(payloadBuf.subarray(rocketIdx + 2));
    await handleEof.done;
    expect(eofLines).toHaveLength(1);
    expect(callTool).toHaveBeenCalledWith('echo', { text: '🚀' }, expect.any(Object));
  });
});

describe('serveHttp', () => {
  it('keeps a multi-byte character that arrives split across two request chunks', async () => {
    let received: unknown;
    const handle = await serveHttp(
      new MCPServer({
        host: makeHost({
          callTool: async (_name, args) => {
            received = args;
            return { content: 'ok', isError: false };
          },
        }),
      }),
      { port: 0 },
    );
    try {
      const body = Buffer.from(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'echo', arguments: { text: 'Türkçe şğ' } },
        }),
        'utf8',
      );
      // Cut inside the two-byte `ğ` and send the halves 50 ms apart, so the
      // server sees them as separate `data` chunks.
      const cut = body.lastIndexOf(Buffer.from('ğ', 'utf8')) + 1;
      const status = await new Promise<number>((resolve, reject) => {
        const req = request(
          handle.url,
          { method: 'POST', headers: { 'content-type': 'application/json' } },
          (res) => {
            res.resume();
            res.on('end', () => resolve(res.statusCode ?? 0));
          },
        );
        req.on('error', reject);
        req.write(body.subarray(0, cut));
        setTimeout(() => req.end(body.subarray(cut)), 50);
      });
      expect(status).toBe(200);
      // Decoding each chunk on its own delivered `Türkçe ş��`.
      expect(received).toEqual({ text: 'Türkçe şğ' });
    } finally {
      await handle.close();
    }
  });

  it('serves JSON-RPC over POST on an ephemeral loopback port', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const r = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      expect(r.status).toBe(200);
      const body = (await r.json()) as { result: { tools: unknown[] } };
      expect(body.result.tools).toHaveLength(1);
    } finally {
      await handle.close();
    }
  });

  it('answers a GET health probe', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const r = await fetch(handle.url);
      expect(r.status).toBe(200);
      expect(((await r.json()) as { status: string }).status).toBe('ok');
    } finally {
      await handle.close();
    }
  });

  it('returns 202 (no body) for notifications', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const r = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
      });
      expect(r.status).toBe(202);
    } finally {
      await handle.close();
    }
  });

  it('enforces bearer token when configured', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), {
      port: 0,
      token: 'secret',
    });
    try {
      const unauth = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(unauth.status).toBe(401);
      const ok = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer secret' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(ok.status).toBe(200);
    } finally {
      await handle.close();
    }
  });

  it('refuses to bind a non-loopback host without a token', async () => {
    await expect(
      serveHttp(new MCPServer({ host: makeHost() }), { host: '0.0.0.0' }),
    ).rejects.toThrow(/non-loopback/);
  });

  it('returns 405 for non-POST and non-GET requests', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const r = await fetch(handle.url, {
        method: 'PUT',
      });
      expect(r.status).toBe(405);
      const body = (await r.json()) as { error: string };
      expect(body.error).toBe('method not allowed');
    } finally {
      await handle.close();
    }
  });

  it('rejects payloads larger than the HTTP body cap', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const outcome = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: 'x'.repeat(5 * 1024 * 1024),
      }).catch((error: unknown) => error);
      if (outcome instanceof Response) expect(outcome.status).toBe(413);
      else expect(outcome).toBeInstanceOf(Error);
    } finally {
      await handle.close();
    }
  });

  it('returns 500 and logs when the protocol handler rejects', async () => {
    const server = new MCPServer({ host: makeHost() });
    vi.spyOn(server, 'handleMessage').mockRejectedValue(new Error('handler failed'));
    const warn = vi.fn();
    const handle = await serveHttp(server, { port: 0, logger: { warn } });
    try {
      const response = await fetch(handle.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      expect(response.status).toBe(500);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('handler failed'));
    } finally {
      await handle.close();
    }
  });

  it('rejects when the requested port is already occupied', async () => {
    const occupied = createServer();
    await new Promise<void>((resolve) => occupied.listen(0, '127.0.0.1', resolve));
    const address = occupied.address();
    if (!address || typeof address === 'string') throw new Error('fixture did not bind');
    try {
      await expect(
        serveHttp(new MCPServer({ host: makeHost() }), {
          host: '127.0.0.1',
          port: address.port,
        }),
      ).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve) => occupied.close(() => resolve()));
    }
  });

  it('formats an IPv6 loopback URL', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), {
      host: '::1',
      port: 0,
    });
    try {
      expect(handle.url).toContain('http://[::1]:');
    } finally {
      await handle.close();
    }
  });

  it('returns JSON-RPC -32700 and -32600 instead of -32020 when modern MCP-Protocol-Version header accompanies malformed JSON or invalid envelope', async () => {
    const handle = await serveHttp(new MCPServer({ host: makeHost() }), { port: 0 });
    try {
      const malformed = await fetch(handle.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'mcp-protocol-version': '2026-07-28',
        },
        body: '{malformed json',
      });
      const malformedJson = (await malformed.json()) as { error?: { code?: number } };
      expect(malformedJson.error?.code).toBe(-32700);

      const invalidEnvelope = await fetch(handle.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'mcp-protocol-version': '2026-07-28',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 7 }),
      });
      const invalidJson = (await invalidEnvelope.json()) as {
        id?: number;
        error?: { code?: number };
      };
      expect(invalidJson.error?.code).toBe(-32600);
      expect(invalidJson.id).toBe(7);
    } finally {
      await handle.close();
    }
  });
});
