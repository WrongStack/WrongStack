import { describe, expect, it } from 'vitest';
import { createCodebaseIndexMcpToolHost } from '../src/adapter.js';
import { parseArgs } from '../src/main.js';

describe('Wave 7 codebase-index-mcp regressions (F1066, F1067, F1068)', () => {
  it('F1066: duplicate empty --token= clears httpToken and sets tokenMissing', () => {
    const res = parseArgs(['--token', 'first-secret', '--token=']);
    expect(res.tokenMissing).toBe(true);
    expect(res.httpToken).toBeUndefined();
  });

  it('F1067: invalid second --port resets httpPort to 0', () => {
    expect(parseArgs(['--port', '8080', '--port', 'not-a-port']).httpPort).toBe(0);
  });

  it('F1068: codebase_index rejects sparse langs array', async () => {
    const host = createCodebaseIndexMcpToolHost(process.cwd(), {
      writable: true,
      dependencies: { executeTool: async (_t: unknown, args: unknown) => args } as never,
    });
    const res = await host.callTool('codebase_index', { langs: new Array(2) } as never);
    expect(res.isError).toBe(true);
  });
});
