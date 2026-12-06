/**
 * Regression: ACP POST bodies must survive TCP chunk boundaries.
 *
 * The config/install/login handlers used to decode each request chunk with
 * Buffer.toString('utf8') independently, so a multi-byte UTF-8 character split
 * across two chunks became U+FFFD and the persisted agent command was silently
 * corrupted. The fix installs req.setEncoding('utf8') (StringDecoder-backed),
 * matching github-client.ts, http-server/api-handlers.ts and
 * requirement-intake-handlers.ts.
 *
 * The failure condition is simulated exactly: the client writes the body in
 * two parts with a bounded scheduling gap so they land as two TCP segments,
 * splitting inside a multi-byte character. Controls: the same body in a single
 * write, and an ASCII body split the same way.
 */
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createHttpServer } from '../src/server/http-server.js';

const TOKEN = 'fixture-token';

interface PostResult {
  status: number;
  json: {
    ok?: boolean;
    acp?: { agents?: Record<string, { command?: string; args?: string[] }> };
  };
}

function postBody(
  port: number,
  path: string,
  parts: readonly Buffer[],
  gapMs: number,
): Promise<PostResult> {
  const total = parts.reduce((n, p) => n + p.length, 0);
  return new Promise<PostResult>((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'POST',
        headers: {
          'X-WS-Token': TOKEN,
          'Content-Type': 'application/json',
          'Content-Length': total,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          try {
            resolve({ status: res.statusCode ?? 0, json: JSON.parse(raw) as PostResult['json'] });
          } catch (err) {
            reject(err);
          }
        });
      },
    );
    req.on('error', reject);
    req.write(parts[0]);
    if (parts.length === 1) {
      req.end();
      return;
    }
    // Bounded scheduling gap so the two writes land as two TCP segments —
    // this IS the failure condition under test, not a wait for completion.
    setTimeout(() => {
      for (const part of parts.slice(1)) req.write(part);
      req.end();
    }, gapMs);
  });
}

function configBody(command: string): Buffer {
  return Buffer.from(
    JSON.stringify({ acp: { agents: { 'unicode-agent': { command, args: ['acp'] } } } }),
    'utf8',
  );
}

describe('ACP POST config body survives chunk-split UTF-8', () => {
  let server: ReturnType<typeof createHttpServer> | undefined;
  let home = '';
  let prevHome: string | undefined;

  afterEach(async () => {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    server = undefined;
    if (prevHome === undefined) delete process.env['WRONGSTACK_HOME'];
    else process.env['WRONGSTACK_HOME'] = prevHome;
    if (home) rmSync(home, { recursive: true, force: true });
    home = '';
  });

  async function serve(): Promise<number> {
    prevHome = process.env['WRONGSTACK_HOME'];
    home = mkdtempSync(join(tmpdir(), 'ws-acp-utf8-'));
    process.env['WRONGSTACK_HOME'] = home;
    server = createHttpServer({
      host: '127.0.0.1',
      distDir: '/unused',
      apiToken: TOKEN,
      requireToken: true,
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener');
    return address.port;
  }

  function persistedCommand(): string | undefined {
    const file = join(home, 'profiles', 'default', 'config.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
      acp?: { agents?: Record<string, { command?: string }> };
    };
    return parsed.acp?.agents?.['unicode-agent']?.command;
  }

  it('keeps a 2-byte character intact when the chunk boundary splits it', async () => {
    const port = await serve();
    const command = 'C:\\Users\\Ersin\\çalışma\\wstack-agent.cmd';
    const body = configBody(command);
    // Split inside 'ç' (0xC3 0xA7): part 1 ends with the lead byte.
    const lead = body.indexOf(0xc3);
    expect(lead).toBeGreaterThan(0);
    const result = await postBody(
      port,
      '/api/acp/config',
      [body.subarray(0, lead + 1), body.subarray(lead + 1)],
      30,
    );
    expect(result.status).toBe(200);
    expect(result.json.ok).toBe(true);
    expect(result.json.acp?.agents?.['unicode-agent']?.command).toBe(command);
    expect(persistedCommand()).toBe(command);
  });

  it('keeps a 4-byte character intact when the chunk boundary splits it', async () => {
    const port = await serve();
    const command = '/home/ersin/🚀-agents/wstack';
    const body = configBody(command);
    // Split inside '🚀' (0xF0 0x9F 0x9A 0x80): part 1 ends with the lead byte.
    const lead = body.indexOf(0xf0);
    expect(lead).toBeGreaterThan(0);
    const result = await postBody(
      port,
      '/api/acp/config',
      [body.subarray(0, lead + 1), body.subarray(lead + 1)],
      30,
    );
    expect(result.status).toBe(200);
    expect(result.json.ok).toBe(true);
    expect(result.json.acp?.agents?.['unicode-agent']?.command).toBe(command);
    expect(persistedCommand()).toBe(command);
  });

  it('control: the same Unicode body in a single write stays intact', async () => {
    const port = await serve();
    const command = 'C:\\Users\\Ersin\\çalışma\\wstack-agent.cmd';
    const result = await postBody(port, '/api/acp/config', [configBody(command)], 0);
    expect(result.status).toBe(200);
    expect(result.json.acp?.agents?.['unicode-agent']?.command).toBe(command);
    expect(persistedCommand()).toBe(command);
  });

  it('control: an ASCII body split across chunks stays intact', async () => {
    const port = await serve();
    const ascii = configBody('plain-agent');
    const mid = Math.floor(ascii.length / 2);
    const result = await postBody(
      port,
      '/api/acp/config',
      [ascii.subarray(0, mid), ascii.subarray(mid)],
      30,
    );
    expect(result.status).toBe(200);
    expect(result.json.acp?.agents?.['unicode-agent']?.command).toBe('plain-agent');
    expect(persistedCommand()).toBe('plain-agent');
  });
});
