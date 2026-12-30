import { describe, expect, it } from 'vitest';
import { LSPServer } from '../src/server/lsp-server.js';
import { applyTextEdits } from '../src/tools/workspace-edit.js';

describe('plug-lsp workspace-edit integer position and start pre-abort regressions', () => {
  it('rejects fractional line and character positions in applyTextEdits', () => {
    expect(() =>
      applyTextEdits('hello\nworld', [
        {
          range: { start: { line: 0.5, character: 0 }, end: { line: 0.5, character: 2 } },
          newText: 'X',
        },
      ]),
    ).toThrow(/non-integer/);
    expect(() =>
      applyTextEdits('hello\nworld', [
        {
          range: { start: { line: 0, character: 0.5 }, end: { line: 0, character: 2 } },
          newText: 'X',
        },
      ]),
    ).toThrow(/non-integer/);
  });

  it('aborts LSPServer.start immediately without emitting starting or spawning on pre-aborted signal', async () => {
    const emitted: string[] = [];
    const server = new LSPServer(
      'test',
      {
        command: process.execPath,
        args: ['-e', 'setTimeout(() => {}, 1000)'],
        languages: ['ts'],
      } as never,
      {
        rootPath: process.cwd(),
        events: { emit: (n: string) => emitted.push(n), on: () => () => {} },
        logger: { info() {}, warn() {}, error() {}, debug() {} },
      } as never,
    );
    const ac = new AbortController();
    ac.abort(new Error('pre-aborted'));
    await expect(server.start(ac.signal)).rejects.toThrow('pre-aborted');
    expect(emitted).toEqual([]);
    expect(server.state).not.toBe('failed');
  });
});
