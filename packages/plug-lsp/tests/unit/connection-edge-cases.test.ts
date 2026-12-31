import { PassThrough, Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { Connection } from '../../src/server/connection.js';
import { applyTextEdits } from '../../src/tools/workspace-edit.js';

describe('plug-lsp edge cases', () => {
  it('keeps stdin error listener after close() so async EPIPE is not uncaught', () => {
    const stdin = new Writable({
      write(_c, _e, cb) {
        cb();
      },
    });
    const stdout = new PassThrough();
    const conn = new Connection(stdin, stdout);
    conn.close();
    expect(() => stdin.emit('error', new Error('EPIPE'))).not.toThrow();
  });

  it('anchors Content-Length header matching against substring headers', async () => {
    const stdin = new Writable({
      write(_c, _e, cb) {
        cb();
      },
    });
    const stdout = new PassThrough();
    const conn = new Connection(stdin, stdout);
    try {
      const body = JSON.stringify({ jsonrpc: '2.0', id: 1, result: 'ok!' });
      const p = conn.sendRequest('ping', null, 500, new AbortController().signal);
      stdout.write(
        `X-Content-Length: 2\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
      );
      expect(await p).toBe('ok!');
    } finally {
      conn.close();
    }
  });

  it('throws LSPError on NaN positions in applyTextEdits', () => {
    expect(() =>
      applyTextEdits('hello world', [
        {
          range: { start: { line: Number.NaN, character: 0 }, end: { line: 0, character: 5 } },
          newText: 'HI',
        },
      ]),
    ).toThrow(/non-integer/i);
  });
});
