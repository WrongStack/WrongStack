/**
 * `tool_script`: a JavaScript program composing tool calls, run in QuickJS
 * with no access to anything but the agent's tool gate.
 */
import type { NestedToolCaller, NestedToolCallResult, Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import { toolFlowMetrics } from '../src/presentation.js';
import { toolScriptTool } from '../src/tool-script.js';

type Call = Parameters<NestedToolCaller>[0];

function harness(answer: (call: Call) => Promise<NestedToolCallResult>) {
  const calls: Call[] = [];
  const ctx = {
    tools: [{ name: 'read' }, { name: 'grep' }, { name: 'codebase-search' }] as Tool[],
    catalogTools: undefined as Tool[] | undefined,
    meta: {} as Record<string, unknown>,
    nestedToolCall: (async (call) => {
      calls.push(call);
      return answer(call);
    }) as NestedToolCaller,
  };
  const run = (
    script: string,
    extra: Record<string, unknown> = {},
    signal?: AbortSignal,
    toolUseId = 'call_1',
  ) =>
    toolScriptTool.execute({ script, ...extra } as never, ctx as never, {
      signal: signal ?? new AbortController().signal,
      toolUseId,
    });
  return { run, calls, ctx };
}

const echo = async (call: Call) => ({
  content: `${call.name}:${JSON.stringify(call.input)}`,
  isError: false,
});

describe('tool_script', () => {
  it('keeps old ToolFlow function names callable without duplicating discovery names', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [{ ...h.ctx.tools[0]!, name: 'canonical', aliases: ['old'] }];
    const output = await h.run(
      "if (tools.names().includes('old')) throw new Error('duplicate discovery identity'); const control = await tools.canonical({id:1}); const alias = await tools.old({id:2}); return { control, alias, names: tools.names() };",
    );
    expect(output).toContain('old:');
    expect(h.calls.map((call) => call.name)).toEqual(['canonical', 'old']);
    expect(output).toContain('canonical');
  });
  it('describes aliases with cost, lifecycle and recovery metadata without executing them', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      {
        name: 'canonical',
        aliases: ['old'],
        description: 'Fixture.',
        permission: 'confirm',
        mutating: true,
        inputSchema: { type: 'object' },
        cost: { kind: 'paid', fanOut: true },
        retrySafe: false,
        preconditions: ['Index ready'],
        deprecated: { since: '1.4', replacedBy: 'replacement' },
        async execute() {
          throw new Error('must not run');
        },
      },
    ];
    const output = await h.run("return tools.describe('old');");
    expect(output).toContain('canonical');
    expect(output).toContain('paid');
    expect(output).toContain('replacement');
    expect(output).toContain('Index ready');
    expect(h.calls).toEqual([]);
  });
  it('returns structured values only through the explicit data helper and keeps text calls compatible', async () => {
    const h = harness(async () => ({
      content: 'formatted preview',
      isError: false,
      data: { files: ['a.ts'], truncated: false },
    }));
    h.ctx.catalogTools = [
      { ...h.ctx.tools[0]!, name: 'data', outputSchema: { type: 'object' } } as Tool,
    ];
    const output = await h.run(`
      if (!tools.describe('data').outputSchema) throw new Error('missing schema');
      const data = await tools.data('data', {});
      const text = await tools.call('data', {});
      return { first: data.files[0], text };
    `);
    expect(output).toContain('"first": "a.ts"');
    expect(output).toContain('"text": "formatted preview"');
    expect(h.calls[0]?.resultFormat).toBe('data');
    expect(h.calls[1]?.resultFormat).toBeUndefined();
  });

  it('transfers scalar null without confusing it with missing structured data', async () => {
    const h = harness(async () => ({ content: 'null', isError: false, data: null }));
    expect(await h.run('return (await tools.data("read", {})) === null;')).toContain('true');
    const legacy = harness(echo);
    await expect(legacy.run('return await tools.data("read", {});')).rejects.toThrow(
      'did not supply structured output',
    );
  });
  it('discovers deferred schemas inside the VM and calls them through the gate', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      ...h.ctx.tools,
      {
        name: 'mcp-report',
        description: 'Read a report',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
        usageHint: 'Supply the report ID.',
        permission: 'confirm',
        mutating: false,
        async execute() {
          return '';
        },
      } as Tool,
    ];
    const out = await h.run(`
      const name = tools.names().find(n => n === 'mcp-report');
      const schema = tools.describe(name);
      if (schema.inputSchema.required[0] !== 'id' || schema.permission !== 'confirm') throw new Error('wrong schema');
      if (schema.usageHint !== 'Supply the report ID.') throw new Error('missing guidance');
      return await tools.call(name, { id: 'r1' });
    `);
    expect(out).toContain('mcp-report:{"id":"r1"}');
    expect(h.calls).toEqual([
      { name: 'mcp-report', input: { id: 'r1' }, parentToolUseId: 'call_1', index: 1 },
    ]);
  });

  it('keeps discovery helpers usable when catalog names collide', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      ...h.ctx.tools,
      ...['call', 'names', 'describe'].map((name) => ({ name }) as Tool),
      toolScriptTool,
    ];
    const out = await h.run(`
      if (tools.names().includes('tool_script')) throw new Error('recursive tool exposed');
      return await Promise.all(['call', 'names', 'describe'].map(n => tools.call(tools.describe(n).name, {})));
    `);
    expect(h.calls.map((c) => c.name)).toEqual(['call', 'names', 'describe']);
    expect(out).toContain('describe:{}');
    await expect(h.run(`return tools.describe('disabled');`)).rejects.toThrow(
      'No enabled tool named "disabled"',
    );
    expect(h.calls).toHaveLength(3);
  });

  it('reduces 50 large fixture results to one small answer', async () => {
    let rawBytes = 0;
    const h = harness(async (call) => {
      const content = JSON.stringify({
        id: (call.input as { id: number }).id,
        detail: 'RAW_DETAIL_'.repeat(1000),
      });
      rawBytes += Buffer.byteLength(content);
      return { content, isError: false };
    });
    const out = await h.run(`
      let count = 0;
      let sum = 0;
      for (let start = 0; start < 50; start += 5) {
        const results = await Promise.all(Array.from({ length: 5 }, (_, i) => tools.read({ id: start + i })));
        for (const text of results) { count++; sum += JSON.parse(text).id; }
      }
      return { count, sum };
    `);
    expect(h.calls).toHaveLength(50);
    expect(out).toContain('"count": 50');
    expect(out).toContain('"sum": 1225');
    expect(out).not.toContain('RAW_DETAIL');
    expect(rawBytes).toBeGreaterThan(500_000);
    expect(Buffer.byteLength(out)).toBeLessThan(150);
    expect(toolFlowMetrics(out)?.toolResultBytes).toBe(rawBytes);
    expect(toolFlowMetrics(out)?.calls).toBe(50);
  });

  it('measures UTF-8 returned text including console output without counting the metrics suffix', async () => {
    const h = harness(async () => ({ content: 'ş🙂', isError: false }));
    const output = await h.run('await tools.read({}); console.log("ö🙂"); return "ğ🙂";');
    expect(toolFlowMetrics(output)?.toolResultBytes).toBe(Buffer.byteLength('ş🙂'));
    expect(toolFlowMetrics(output)?.returnedBytes).toBe(
      Buffer.byteLength(output.slice(0, output.lastIndexOf('\n\nToolFlow bytes:'))),
    );
  });

  it('composes tool calls and returns only the final value', async () => {
    const h = harness(echo);
    const out = await h.run(`
      const a = await tools.read({ path: 'a.ts' });
      const b = await tools.call('codebase-search', { query: 'x' });
      return { a, b };
    `);
    expect(out).toContain('"a": "read:{\\"path\\":\\"a.ts\\"}"');
    expect(out).toContain('"b": "codebase-search:{\\"query\\":\\"x\\"}"');
    expect(out).toContain('(2 tool calls: read, codebase-search)');
    // Numbered under the script's own call, for the session record.
    expect(h.calls.map((c) => [c.parentToolUseId, c.index])).toEqual([
      ['call_1', 1],
      ['call_1', 2],
    ]);
  });

  it('runs calls side by side with Promise.all', async () => {
    let inFlight = 0;
    let peak = 0;
    const h = harness(async (call) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 30));
      inFlight--;
      return echo(call);
    });
    const out = await h.run(
      `return (await Promise.all(['a','b','c'].map((p) => tools.read({ path: p })))).length;`,
    );
    expect(out.startsWith('3')).toBe(true);
    expect(peak).toBe(3);
  });

  it('turns a failed call into an exception the script can catch', async () => {
    const h = harness(async () => ({ content: 'no such file', isError: true }));
    const out = await h.run(
      `try { await tools.read({ path: 'x' }); } catch (e) { return 'caught: ' + e.message; }`,
    );
    expect(out).toContain('caught: no such file');
    expect(out).toContain('(1 tool call: read (1 failed))');
    expect(toolFlowMetrics(out)?.failedCalls).toBe(1);
  });

  it('reports an uncaught error with the calls that already ran', async () => {
    const h = harness(echo);
    await expect(h.run(`await tools.grep({ q: 'x' }); throw new Error('boom');`)).rejects.toThrow(
      'The script failed: Error: boom (1 tool call: grep)',
    );
    await expect(h.run('return (;')).rejects.toThrow('SyntaxError');
  });

  it('reports a thrown non-Error value with the calls that already ran', async () => {
    const h = harness(echo);
    for (const tail of ['throw null;', 'throw undefined;', 'return Promise.reject();']) {
      await expect(h.run(`await tools.grep({ q: 'x' }); ${tail}`)).rejects.toThrow(
        '(1 tool call: grep)',
      );
    }
  });

  it('has no filesystem, network, process or module access', async () => {
    const h = harness(echo);
    const out = await h.run(
      'return [typeof require, typeof process, typeof fetch, typeof std, typeof os, typeof XMLHttpRequest].join(",");',
    );
    expect(out.split('\n')[0]).toBe('undefined,undefined,undefined,undefined,undefined,undefined');
    await expect(h.run(`await import('fs');`)).rejects.toThrow(/script failed/);
    expect(h.calls).toEqual([]);
  });

  it('stops a script that runs past its time limit or loops forever', async () => {
    const h = harness(echo);
    await expect(h.run('while (true) {}', { timeout_ms: 300 })).rejects.toThrow(
      'ran past its 300 ms limit',
    );
    await expect(h.run(`await new Promise(() => {});`, { timeout_ms: 200 })).rejects.toThrow(
      'ran past its 200 ms limit',
    );
  });

  it('stops a script that computes without pausing, even with no time limit', async () => {
    const h = harness(echo);
    // An endless loop never yields to the event loop, so nothing else could stop it.
    await expect(h.run('while (true) {}', { timeout_ms: 0 })).rejects.toThrow(
      'computed for 5000 ms without pausing at an await',
    );
  }, 20_000);

  it('lets computation that pauses at awaits add up past the unpaused limit', async () => {
    const h = harness(echo);
    const out = await h.run(
      `for (let i = 0; i < 3; i++) {
         const end = Date.now() + 2000;
         while (Date.now() < end) {}
         await tools.read({ i });
       }
       return 'computed about 6s';`,
      { timeout_ms: 0 },
    );
    expect(out.startsWith('computed about 6s')).toBe(true);
  }, 30_000);

  it('has no call limit or output cut of its own', async () => {
    const h = harness(echo);
    const out = await h.run(
      `for (let i = 0; i < 80; i++) await tools.read({ i });
       console.log('y'.repeat(20000));
       return 'x'.repeat(150000);`,
    );
    expect(h.calls).toHaveLength(80);
    expect(out).toContain('x'.repeat(150000));
    expect(out).toContain(`console:\n${'y'.repeat(20000)}`);
    expect(out).toContain('(80 tool calls: read ×80)');
    // Its own timer governs `timeout_ms`, so the executor's generic ceiling does not apply.
    expect(toolScriptTool.managesOwnTimeout).toBe(true);
  });

  it('holds a script to its memory limit', async () => {
    const h = harness(echo);
    // The script has to fill the whole 64 MiB guard before QuickJS throws, which takes about 5.6 s
    // on an idle machine and longer when the suite runs in parallel. Its allocation is the thing
    // under test, so the budget is raised here instead of shrinking it.
    await expect(h.run(`const a = []; while (true) a.push('x'.repeat(1 << 20));`)).rejects.toThrow(
      /out of memory/,
    );
  }, 60_000);

  it('refuses calls past max_calls and a script inside a script', async () => {
    const h = harness(echo);
    const out = await h.run(
      `const r = [];
       for (let i = 0; i < 3; i++) { try { r.push(await tools.read({ i })); } catch (e) { r.push(e.message); } }
       try { await tools.call('tool_script', { script: 'return 1' }); } catch (e) { r.push(e.message); }
       return r;`,
      { max_calls: 2 },
    );
    expect(out).toContain('The script reached its limit of 2 tool calls.');
    expect(out).toContain('A tool script cannot run another tool script.');
    expect(h.calls).toHaveLength(2);
  });

  it('stops when the run is aborted', async () => {
    let complete: ((value: { content: string; isError: boolean }) => void) | undefined;
    const h = harness(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const controller = new AbortController();
    const pending = h.run(`await tools.read({ path: 'slow' });`, {}, controller.signal);
    setTimeout(() => controller.abort(), 50);
    await expect(pending).rejects.toThrow('the run was stopped');
    // Keep the context locked until already-started effects settle.
    expect(h.ctx.meta.toolScriptRunning).toBe(true);
    await expect(h.run('return 1')).rejects.toThrow('started calls that still run');
    complete?.({ content: 'done', isError: false });
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.ctx.meta.toolScriptRunning).toBeUndefined();
  });

  it('reports a cut-short call still in flight as running, not failed', async () => {
    // A write still running must not read as failed: the model would repeat it.
    const h = harness((call) =>
      (call.input as { n: number }).n === 1
        ? Promise.resolve({ content: 'no such file', isError: true })
        : new Promise(() => {}),
    );
    const message = await h
      .run(
        `try { await tools.read({ n: 1 }); } catch {} tools.read({ n: 2 }); await new Promise(() => {});`,
        { timeout_ms: 200 },
      )
      .catch((err: Error) => err.message);
    expect(message).toContain(
      '2 tool calls: read ×2 (1 failed); calls already started keep running',
    );

    const settled = harness(async () => ({ content: 'no such file', isError: true }));
    const onlyFailed = await settled
      .run(`try { await tools.read({ n: 1 }); } catch {} await new Promise(() => {});`, {
        timeout_ms: 200,
      })
      .catch((err: Error) => err.message);
    expect(onlyFailed).toContain('1 tool call: read (1 failed).');
    expect(onlyFailed).not.toContain('keep running');
  });

  it('starts no calls for an already-aborted run', async () => {
    const h = harness(echo);
    const controller = new AbortController();
    controller.abort();
    await expect(h.run('await tools.read({});', {}, controller.signal)).rejects.toThrow(
      'the run was stopped',
    );
    expect(h.calls).toHaveLength(0);
    expect(h.ctx.meta.toolScriptRunning).toBeUndefined();
  });

  it('rejects unawaited effects and releases the lock only after they settle', async () => {
    let complete: ((value: { content: string; isError: boolean }) => void) | undefined;
    const h = harness(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    await expect(h.run('tools.read({}); return "done";')).rejects.toThrow('unfinished tool calls');
    expect(h.ctx.meta.toolScriptRunning).toBe(true);
    complete?.({ content: 'done', isError: false });
    await new Promise((resolve) => setImmediate(resolve));
    expect(h.ctx.meta.toolScriptRunning).toBeUndefined();
    expect(await h.run('return "recovered";')).toContain('recovered');
  });

  it('runs scripts started side by side one after the other', async () => {
    // The ids are what `tool_use` gives them: "<its own call>~1".
    let active = 0;
    let most = 0;
    const h = harness(async (call) => {
      most = Math.max(most, ++active);
      await new Promise((resolve) => setTimeout(resolve, 20));
      active -= 1;
      return echo(call);
    });
    const ids = ['call_a~1', 'call_b~1', 'call_c~1'];
    const results = await Promise.all(
      ids.map((id) => h.run(`return await tools.read({ id: '${id}' });`, {}, undefined, id)),
    );
    ids.forEach((id, i) => {
      expect(results[i]).toContain(id);
    });
    expect(most).toBe(1);
    expect(h.ctx.meta.toolScriptRunning).toBeUndefined();
  });

  it('refuses a script that the running script started through another tool', async () => {
    let inner: Promise<unknown> | undefined;
    const h = harness(async () => {
      inner = h.run('return 1', {}, undefined, 'call_a~1~1').catch((err: Error) => err.message);
      return { content: String(await inner), isError: true };
    });
    await h.run(`return await tools.read({});`, {}, undefined, 'call_a').catch(() => {});
    expect(await inner).toContain('cannot run inside another tool script');
  });

  it('stops a waiting script when the run is aborted', async () => {
    const h = harness(async (call) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      return echo(call);
    });
    const controller = new AbortController();
    const first = h.run('return await tools.read({});', {}, undefined, 'call_a');
    const second = h.run('return 1', {}, controller.signal, 'call_b');
    setTimeout(() => controller.abort(), 20);
    await expect(second).rejects.toThrow('the run was stopped');
    await expect(first).resolves.toContain('read');
  });

  it('returns console output with the result', async () => {
    const h = harness(echo);
    const out = await h.run(`console.log('step', 1, { ok: true }); return 'done';`);
    expect(out).toContain('done');
    expect(out).toContain('console:\nstep 1 {\n  "ok": true\n}');
  });

  it('refuses to run without the agent tool gate', async () => {
    await expect(
      toolScriptTool.execute({ script: 'return 1' }, { tools: [], meta: {} } as never, {
        signal: new AbortController().signal,
      }),
    ).rejects.toThrow('no tool gate');
  });

  it('strips TypeScript syntax before executing in QuickJS', async () => {
    const h = harness(echo);
    const out = await h.run(`
      interface Summary { path: string; body: string }
      const files: readonly string[] = ['a.ts', 'b.ts'] as const;
      const results: Summary[] = await Promise.all(
        files.map(async (path: string): Promise<Summary> => ({
          path,
          body: await tools.read({ path }),
        })),
      );
      return results.map((item: Summary) => item.path);
    `);
    expect(out).toContain('"a.ts"');
    expect(out).toContain('"b.ts"');
    expect(h.calls).toHaveLength(2);
  });

  it('exposes collision-safe grouped namespaces for hyphen and underscore tools', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      { name: 'codebase-search' } as Tool,
      { name: 'codebase-read-symbol' } as Tool,
      { name: 'lsp_diagnostics' } as Tool,
      // `kanban` exists as a top-level tool, so `tools.kanban` must remain callable (not overwritten).
      { name: 'kanban' } as Tool,
      { name: 'kanban_queue' } as Tool,
    ];
    const out = await h.run(`
      const a = await tools.codebase.search({ query: 'foo' });
      const b = await tools.codebase.readSymbol({ symbol: 'Bar' });
      const c = await tools.lsp.diagnostics({ path: 'src/a.ts' });
      const d = await tools.kanban({ action: 'list' });
      const e = await tools.kanban_queue({ action: 'peek' });
      return { a, b, c, d, e };
    `);
    expect(h.calls.map((c) => c.name)).toEqual([
      'codebase-search',
      'codebase-read-symbol',
      'lsp_diagnostics',
      'kanban',
      'kanban_queue',
    ]);
    expect(out).toContain('codebase-read-symbol');
    expect(out).toContain('lsp_diagnostics');
  });

  it('returns compact TypeScript signatures via tools.signatures without calling tools', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      {
        name: 'codebase-search',
        description: 'Search indexed codebase symbols.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, limit: { type: 'integer' } },
          required: ['query'],
        },
        outputSchema: {
          type: 'object',
          properties: { hits: { type: 'array', items: { type: 'string' } } },
        },
      } as unknown as Tool,
      {
        name: 'read',
        description: 'Read a file.',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
      } as unknown as Tool,
    ];
    const out = await h.run(`
      const filtered = tools.signatures('codebase');
      const byList = tools.signatures(['read']);
      return { filtered, byList };
    `);
    expect(h.calls).toEqual([]);
    expect(out).toContain(
      'codebase-search(input: { query: string; limit?: number }): Promise<string>',
    );
    expect(out).toContain('data: { hits?: string[] }');
    expect(out).toContain('read(input: { path: string }): Promise<string>');
  });

  it('appends compact signature hint on input/validation errors for self-healing', async () => {
    const h = harness(async () => ({
      content: 'Validation failed: missing required property "path"',
      isError: true,
    }));
    h.ctx.catalogTools = [
      {
        name: 'read',
        description: 'Read a file.',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' }, limit: { type: 'integer' } },
          required: ['path'],
        },
      } as unknown as Tool,
    ];
    const out = await h.run(`
      try {
        await tools.read({ file: 'a.ts' });
      } catch (err) {
        return err.message;
      }
    `);
    expect(out).toContain(
      'Expected signature: read(input: { path: string; limit?: number }): Promise<string>',
    );
  });

  it('provides mapConcurrent helper that preserves order and bounds concurrency', async () => {
    let inFlight = 0;
    let peak = 0;
    const h = harness(async (call) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 15));
      inFlight--;
      return { content: String((call.input as { i: number }).i * 10), isError: false };
    });
    const out = await h.run(`
      const values = await mapConcurrent([1, 2, 3, 4, 5, 6], 2, async (i) => Number(await tools.read({ i })));
      return values;
    `);
    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBe(2);
    expect(out).toContain('10');
    expect(out).toContain('60');
  });

  it('exposes ergonomic tools.data.<name> and tools.data.<ns>.<method> shortcuts for outputSchema tools', async () => {
    const h = harness(async (call) => ({
      content: 'text fallback',
      isError: false,
      data: { called: call.name, input: call.input },
    }));
    h.ctx.catalogTools = [
      { name: 'read', outputSchema: { type: 'object' } } as Tool,
      { name: 'codebase-search', outputSchema: { type: 'object' } } as Tool,
      { name: 'codebase-impact-analysis', outputSchema: { type: 'object' } } as Tool,
      { name: 'plain-text-only' } as Tool,
    ];
    const out = await h.run(`
      const r1 = await tools.data.read({ path: 'a.ts' });
      const r2 = await tools.data.codebase.search({ query: 'auth' });
      const r3 = await tools.data.codebase.impactAnalysis({ symbol: 'login' });
      const hasPlain = 'plain' in tools.data;
      return { r1, r2, r3, hasPlain };
    `);
    expect(h.calls.map((c) => [c.name, c.resultFormat])).toEqual([
      ['read', 'data'],
      ['codebase-search', 'data'],
      ['codebase-impact-analysis', 'data'],
    ]);
    expect(out).toContain('"called": "codebase-search"');
    expect(out).toContain('"called": "codebase-impact-analysis"');
    expect(out).toContain('"hasPlain": false');
  });

  it('exposes tools.json shortcuts that auto-parse JSON output and reject non-JSON cleanly', async () => {
    const h = harness(async (call) => {
      if (call.name === 'plain') return { content: 'not json at all', isError: false };
      return {
        content: JSON.stringify({ ok: true, tool: call.name, input: call.input }),
        isError: false,
      };
    });
    h.ctx.catalogTools = [
      { name: 'read' } as Tool,
      { name: 'codebase-search' } as Tool,
      { name: 'plain' } as Tool,
    ];
    const out = await h.run(`
      const a = await tools.json('read', { path: 'a.ts' });
      const b = await tools.json.read({ path: 'b.ts' });
      const c = await tools.json.codebase.search({ query: 'auth' });
      let errMsg = '';
      try {
        await tools.json.plain({});
      } catch (err) {
        errMsg = err.message;
      }
      return { a, b, c, errMsg };
    `);
    expect(out).toContain('"tool": "codebase-search"');
    expect(out).toContain('"path": "b.ts"');
    expect(out).toContain('did not return valid JSON');
  });

  it('tells the script a non-JSON tools.json result already ran and must not be repeated', async () => {
    let writes = 0;
    const h = harness(async () => {
      writes += 1;
      return { content: 'created file a.ts (12 bytes)', isError: false };
    });
    h.ctx.catalogTools = [{ name: 'write' } as Tool];
    const out = await h.run(`
      let errMsg = '';
      try {
        await tools.json.write({ path: 'a.ts', content: 'x' });
      } catch (err) {
        errMsg = err.message;
      }
      return errMsg;
    `);
    expect(writes).toBe(1);
    expect(out).toContain('did not return valid JSON');
    // The text it returned is kept for recovery, and the message says not to run it again.
    expect(out).toContain('created file a.ts');
    expect(out).toMatch(/already ran/);
    expect(out).toMatch(/do not (call it again|repeat)/i);
    // It must not steer the script into repeating the call as a way to see the output.
    expect(out).not.toMatch(/Use tools\.call\("write"/);
  });

  it('exposes first-class models namespace routed through the same tool gate', async () => {
    const h = harness(async (call) => {
      if (call.name === 'jev') {
        return { content: JSON.stringify({ answers: { relevant: { p: 0.91 } } }), isError: false };
      }
      if (call.name === 'llm') {
        return { content: JSON.stringify({ text: 'summary ok' }), isError: false };
      }
      if (call.name === 'council') {
        return { content: 'plain text verdict', isError: false };
      }
      return echo(call);
    });
    h.ctx.catalogTools = [
      { name: 'jev' } as Tool,
      { name: 'llm' } as Tool,
      { name: 'council' } as Tool,
    ];
    const out = await h.run(`
      const avail = models.available();
      const verdict = await models.classify({ state: 'ctx', questions: [] });
      const summary = await models.complete('summarize this');
      const debate = await models.council('ship now?');
      return { avail, p: verdict.answers.relevant.p, text: summary.text, debate };
    `);
    expect(h.calls).toEqual([
      expect.objectContaining({ name: 'jev', input: { state: 'ctx', questions: [] } }),
      expect.objectContaining({ name: 'llm', input: { userPrompt: 'summarize this' } }),
      expect.objectContaining({ name: 'council', input: { question: 'ship now?' } }),
    ]);
    expect(out).toContain('"classify": true');
    expect(out).toContain('"p": 0.91');
    expect(out).toContain('"text": "summary ok"');
    expect(out).toContain('"debate": "plain text verdict"');
  });

  it('reports unavailable helper models cleanly and enforces max_calls on models.*', async () => {
    const h = harness(async () => ({ content: '{"ok":true}', isError: false }));
    h.ctx.catalogTools = [{ name: 'llm' } as Tool];
    const out = await h.run(
      `
      const avail = models.available();
      let missingErr = '';
      try {
        await models.classify({ state: 'x', questions: [] });
      } catch (err) {
        missingErr = err.message;
      }
      const first = await models.complete('one');
      let limitErr = '';
      try {
        await models.complete('two');
      } catch (err) {
        limitErr = err.message;
      }
      return { avail, missingErr, first, limitErr };
    `,
      { max_calls: 1 },
    );
    expect(out).toContain('"classify": false');
    expect(out).toContain('"complete": true');
    expect(out).toContain('is not enabled in this session');
    expect(out).toContain('reached its limit of 1 tool calls');
    expect(h.calls).toHaveLength(1);
  });

  it('exposes synchronous global api(query?) inside QuickJS with zero tool calls', async () => {
    const h = harness(echo);
    h.ctx.catalogTools = [
      {
        name: 'read',
        description: 'Read a file.',
        usageHint: 'Pass a relative path.',
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
      } as unknown as Tool,
      {
        name: 'codebase-search',
        description: 'Search symbols.',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      } as unknown as Tool,
    ];
    const out = await h.run(`
      const index = api();
      const cb = api('codebase');
      const one = api('read');
      return { index, cb, one };
    `);
    expect(h.calls).toEqual([]);
    expect(out).toContain('ToolFlow API (2 tools)');
    expect(out).toContain('codebase-search(input: { query: string })');
    expect(out).toContain('Usage: Pass a relative path.');
  });
});
