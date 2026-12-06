import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { definePlugin } from '../src/index.js';
import { createPluginTestHarness, fauxText, fauxToolUse } from '../src/testing/index.js';

describe('@wrongstack/plugin-sdk/testing', () => {
  it('runs a plugin tool end-to-end through the real Agent loop on a faux model', async () => {
    let count = 0;
    const tallyPlugin = definePlugin(
      {
        name: 'tally-test',
        version: '1.0.0',
      },
      (api) => {
        api.tools.register({
          name: 'tally_add',
          description: 'Add a delta to the tally.',
          permission: 'auto',
          mutating: false,
          inputSchema: {
            type: 'object',
            properties: {
              delta: { type: 'integer' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['delta'],
          },
          async execute(input: { delta: number; tags?: string[] }) {
            count += input.delta;
            return JSON.stringify({ count, tags: input.tags ?? [] });
          },
        });
        api.slashCommands.register({
          name: 'tally',
          description: 'Show current tally',
          async run() {
            return { message: `tally=${count}` };
          },
        });
      },
    );

    const harness = await createPluginTestHarness({
      plugins: [tallyPlugin],
      turns: [
        // Deliberately pass coerced shapes ("5" -> 5, "alpha" -> ["alpha"]) to prove
        // the real ToolExecutor validation + coercion pipeline runs end-to-end.
        fauxToolUse('tally_add', { delta: '5', tags: 'alpha' }),
        fauxText('Done! The tally is now 5.'),
      ],
    });

    const workspaceDir = harness.workspaceDir;
    expect(existsSync(workspaceDir)).toBe(true);

    try {
      const turn = await harness.ask('Please increment the tally by 5.');
      expect(turn.text).toBe('Done! The tally is now 5.');
      expect(turn.requests).toHaveLength(2);
      expect(turn.toolCalls).toHaveLength(1);
      expect(turn.toolCalls[0]?.name).toBe('tally_add');
      expect(count).toBe(5);

      // Direct tool call + slash command invocation
      const direct = await harness.callTool('tally_add', { delta: 3 });
      expect(direct.isError).toBe(false);
      expect(JSON.parse(direct.content)).toEqual({ count: 8, tags: [] });

      const cmd = await harness.runCommand('/tally-test:tally');
      expect(cmd?.message).toBe('tally=8');
    } finally {
      await harness.close();
    }

    // Temp workspace is removed automatically on close()
    expect(existsSync(workspaceDir)).toBe(false);
  });

  it('supports hot-reloading a plugin across turns and routes api.llm to the faux provider', async () => {
    const v1 = definePlugin(
      {
        name: 'echo-plugin',
        version: '1.0.0',
      },
      (api) => {
        api.tools.register({
          name: 'echo_llm',
          description: 'Ask helper LLM',
          permission: 'auto',
          mutating: false,
          inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } },
          async execute(input: { prompt?: string }) {
            const res = await api.llm!.complete(input.prompt ?? 'hi');
            return `v1:${res.text}`;
          },
        });
      },
    );

    const v2 = definePlugin(
      {
        name: 'echo-plugin',
        version: '2.0.0',
      },
      (api) => {
        api.tools.register({
          name: 'echo_llm',
          description: 'Ask helper LLM v2',
          permission: 'auto',
          mutating: false,
          inputSchema: { type: 'object', properties: { prompt: { type: 'string' } } },
          async execute(input: { prompt?: string }) {
            const res = await api.llm!.complete(input.prompt ?? 'hi');
            return `v2:${res.text}`;
          },
        });
      },
    );

    await using harness = await createPluginTestHarness({
      plugins: [v1],
      turns: [fauxText('helper-reply-1'), fauxText('helper-reply-2')],
    });

    const first = await harness.callTool('echo_llm', { prompt: 'hello' });
    expect(first.isError).toBe(false);
    expect(first.content).toBe('v1:helper-reply-1');

    const reloaded = await harness.reloadPlugin(v2);
    expect(reloaded.status).toBe('reloaded');
    expect(reloaded.previousVersion).toBe('1.0.0');
    expect(reloaded.version).toBe('2.0.0');

    const second = await harness.callTool('echo_llm', { prompt: 'hello again' });
    expect(second.isError).toBe(false);
    expect(second.content).toBe('v2:helper-reply-2');

    expect(await harness.unloadPlugin('echo-plugin')).toBe(true);
    expect(harness.tools.get('echo_llm')).toBeUndefined();
  });

  it('cleans up its temp workspace when setup is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      createPluginTestHarness({
        plugins: [],
        signal: controller.signal,
      }),
    ).rejects.toThrow(/aborted/i);
  });

  it('accounts out-of-band plugin spend via api.appendUsage without clobbering leader context snapshot', async () => {
    const subagentPlugin = definePlugin(
      {
        name: 'subagent-usage',
        version: '1.0.0',
      },
      (api) => {
        api.tools.register({
          name: 'run_subagent',
          description: 'Simulate a subagent reporting out-of-band usage',
          permission: 'auto',
          mutating: false,
          inputSchema: { type: 'object', properties: {} },
          async execute() {
            api.appendUsage?.({
              usage: { input: 400, output: 120, cacheRead: 100 },
              model: 'claude-haiku-4-5',
              provider: 'anthropic',
              source: 'subagent',
            });
            return 'subagent-done';
          },
        });
      },
    );

    await using harness = await createPluginTestHarness({
      plugins: [subagentPlugin],
      turns: [
        // Leader turn with a large prompt (2,000 input tokens)
        fauxText('Leader response.', { input: 2_000, output: 50 }),
      ],
    });

    const accounted: Array<{ input: number; output: number; model?: string | undefined }> = [];
    harness.events.on('token.accounted', (ev) => {
      accounted.push({
        input: ev.deltaUsage?.input ?? ev.usage.input,
        output: ev.deltaUsage?.output ?? ev.usage.output,
        model: ev.model,
      });
    });

    await harness.ask('Hello leader');
    expect(harness.ctx.tokenCounter.currentRequestTokens()).toEqual({
      input: 2_000,
      cacheRead: 0,
      cacheWrite: 0,
    });

    const res = await harness.callTool('run_subagent', {});
    expect(res.isError).toBe(false);
    expect(res.content).toBe('subagent-done');

    // Cumulative totals include both leader (2000/50) and plugin subagent (400/120/100 cacheRead)
    expect(harness.ctx.tokenCounter.total()).toMatchObject({
      input: 2_400,
      output: 170,
      cacheRead: 100,
    });
    // Leader's current-request snapshot is preserved (not overwritten by the 400-token subagent!)
    expect(harness.ctx.tokenCounter.currentRequestTokens()).toEqual({
      input: 2_000,
      cacheRead: 0,
      cacheWrite: 0,
    });
    // Live UI telemetry received the plugin usage event
    expect(
      accounted.some((e) => e.input === 400 && e.output === 120 && e.model === 'claude-haiku-4-5'),
    ).toBe(true);
  });
});
