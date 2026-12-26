import { describe, expect, it } from 'vitest';
import { SCRIPT_RUNNING_META_KEY } from '../src/script-turn.js';
import { toolScriptTool } from '../src/tool-script.js';

describe('Round 9 toolflow audit regressions (F3495, F3499)', () => {
  it('clears SCRIPT_RUNNING_META_KEY when nestedToolCall throws synchronously (F3495)', async () => {
    const meta: Record<string, unknown> = {};
    const ctx = {
      tools: [
        {
          name: 'boom',
          description: 'throws',
          inputSchema: { type: 'object', properties: {} },
          permission: 'auto',
          mutating: false,
          execute: async () => ({ content: 'ok' }),
        },
      ],
      meta,
      nestedToolCall: () => {
        throw new Error('sync boom');
      },
    } as never;

    await toolScriptTool
      .execute({ script: 'return await tools.boom({});' }, ctx, {
        signal: new AbortController().signal,
        toolUseId: 't1',
      } as never)
      .catch(() => undefined);

    expect(meta[SCRIPT_RUNNING_META_KEY]).toBeUndefined();
  });

  it('does not treat toolUseId starting with "~" as nested inside empty toolUseId (F3499)', async () => {
    const meta: Record<string, unknown> = {};
    let release!: () => void;
    const ctx = {
      tools: [
        {
          name: 'slow',
          description: 'd',
          inputSchema: { type: 'object', properties: {} },
          permission: 'auto',
          mutating: false,
          execute: async () => ({ content: 'ok' }),
        },
      ],
      meta,
      nestedToolCall: () =>
        new Promise((r) => {
          release = () => r({ content: 'done', isError: false });
        }),
    } as never;

    const p1 = toolScriptTool.execute({ script: 'return await tools.slow({});' }, ctx, {
      signal: new AbortController().signal,
    } as never);
    await new Promise((r) => setTimeout(r, 15));
    const p2 = toolScriptTool.execute({ script: 'return 1;' }, ctx, {
      signal: new AbortController().signal,
      toolUseId: '~abc',
    } as never);
    await new Promise((r) => setTimeout(r, 15));
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(JSON.stringify(r1)).toContain('done');
    expect(JSON.stringify(r2)).toContain('1');
  });
});
