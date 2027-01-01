import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { mergeConfig } from '../src/config.js';
import { LSPRegistry } from '../src/registry.js';
import { Connection } from '../src/server/connection.js';

describe('Wave 5 plug-lsp regressions (F1014, F1015, F1016)', () => {
  it('F1014: Connection still replies to server-initiated request with method="error"', async () => {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    let written = '';
    stdin.on('data', (chunk) => {
      written += chunk.toString('utf8');
    });
    const conn = new Connection(stdin, stdout);
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'error', params: {} });
    stdout.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
    await new Promise((r) => setTimeout(r, 20));
    conn.close();
    expect(written).toContain('"id":1');
  });

  it('F1015: LSPRegistry.setServerEnabled rejects prototype keys with ServerNotFound', async () => {
    const reg = new LSPRegistry(
      { enabled: true, autoInstall: false, servers: {} } as never,
      { openDocuments: () => [] } as never,
      { cwd: process.cwd(), log: () => {} } as never,
    );
    await expect(reg.setServerEnabled('toString', false)).rejects.toThrow(/No LSP server named/);
  });

  it('F1016: mergeConfig defines __proto__ server name as own property without mutating prototype', () => {
    const cfg = mergeConfig(
      JSON.parse('{"servers":{"__proto__":{"command":"echo","languages":["typescript"]}}}'),
    );
    expect(Object.hasOwn(cfg.servers, '__proto__')).toBe(true);
    expect(Object.getPrototypeOf(cfg.servers)).toBe(Object.prototype);
  });
});
