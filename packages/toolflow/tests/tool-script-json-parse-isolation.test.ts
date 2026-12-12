import { describe, expect, it } from 'vitest';
import { toolScriptTool } from '../src/tool-script.js';

describe('toolScriptTool host-to-VM JSON.parse isolation (F3149)', () => {
  const makeCtx = () => ({
    meta: {},
    tools: [
      {
        name: 'read',
        description: 'read stub',
        inputSchema: { type: 'object', properties: {} },
        outputSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      },
    ],
    nestedToolCall: async () => ({
      content: '{"ok":true}',
      data: { ok: true },
      isError: false,
    }),
  });

  it('uses pristine intrinsic JSON.parse even when script overwrites JSON.parse with an infinite loop', async () => {
    const out = (await toolScriptTool.execute(
      {
        script: `
          JSON.parse = () => { while (true) {} };
          return await tools.json.read({});
        `,
        timeout_ms: 5000,
      },
      makeCtx() as never,
      { signal: new AbortController().signal, toolUseId: 'c1' } as never,
    )) as string;
    expect(out).toMatch(/"ok":\s*true/);
  });

  it('still transfers structured tool data, tools.describe, and models.available when JSON.parse is deleted', async () => {
    const out = (await toolScriptTool.execute(
      {
        script: `
          delete JSON.parse;
          const d = await tools.data.read({});
          const desc = tools.describe('read');
          const avail = models.available();
          return { ok: d.ok, descName: desc.name, hasToolsArray: Array.isArray(avail.tools) };
        `,
        timeout_ms: 5000,
      },
      makeCtx() as never,
      { signal: new AbortController().signal, toolUseId: 'c2' } as never,
    )) as string;
    expect(out).toMatch(/"ok":\s*true/);
    expect(out).toMatch(/"descName":\s*"read"/);
    expect(out).toMatch(/"hasToolsArray":\s*true/);
  });
});
