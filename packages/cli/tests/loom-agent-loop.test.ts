import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Container, EventBus, TOKENS } from '@wrongstack/contracts/kernel';
import type { Provider, Request, Response } from '@wrongstack/contracts/types';
import { Agent, Context, createDefaultPipelines } from '@wrongstack/core/agent';
import { DefaultErrorHandler, DefaultRetryPolicy, ToolExecutor } from '@wrongstack/core/execution';
import { DefaultLogger, DefaultTokenCounter } from '@wrongstack/core/infrastructure';
import { ProviderRegistry, ToolRegistry } from '@wrongstack/core/registry';
import { DefaultPermissionPolicy, DefaultSecretScrubber } from '@wrongstack/core/security';
import { DefaultSessionStore } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { expect, it, vi } from 'vitest';
import { registerBuiltinTools } from '../src/boot/tool-registry.js';

// Read only the result delivered to the provider, never the tool's return value.
function resultText(request: Request, id: string): string {
  for (const message of request.messages) {
    if (!Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block.type === 'tool_result' && block.tool_use_id === id) return block.content;
    }
  }
  return '';
}

it.each(['yes', 'no'])(
  'carries Loom evidence through the minimal agent loop (answer: %s)',
  async (answer) => {
    const root = await mkdtemp(join(tmpdir(), 'loom-loop-'));
    const projectRoot = join(root, 'test project');
    vi.stubEnv('WRONGSTACK_HOME', join(root, 'home'));
    vi.stubEnv('WRONGSTACK_LOOM_NODE', undefined);
    vi.stubEnv(
      'WRONGSTACK_LOOM_WSTACK',
      fileURLToPath(new URL('../dist/index.js', import.meta.url)),
    );
    try {
      await mkdir(projectRoot);
      await writeFile(
        join(projectRoot, 'package.json'),
        JSON.stringify({
          packageManager: 'bun@1.4.4',
          scripts: { test: 'echo PRIVATE-BODY', typecheck: 'tsc', lint: 'lint', build: 'build' },
        }),
      );
      const tools = new ToolRegistry();
      const events = new EventBus();
      registerBuiltinTools({
        toolRegistry: tools,
        events,
        tier: 'minimal',
        compactor: {},
        memoryStore: null,
        config: { features: { memory: false } },
        wpaths: resolveWstackPaths({ projectRoot }),
      });
      const container = new Container();
      container.bind(TOKENS.Logger, () => new DefaultLogger({ level: 'error', stderr: false }));
      container.bind(TOKENS.RetryPolicy, () => new DefaultRetryPolicy());
      container.bind(TOKENS.ErrorHandler, () => new DefaultErrorHandler());
      container.bind(TOKENS.SecretScrubber, () => new DefaultSecretScrubber());
      container.bind(TOKENS.TokenCounter, () => new DefaultTokenCounter());
      // Even when the outer policy allows the tool, Loom requires a personal decision.
      container.bind(
        TOKENS.PermissionPolicy,
        () =>
          new DefaultPermissionPolicy({
            trustFile: join(root, 'trust.json'),
            yolo: true,
          }),
      );
      const replies = new Map<string, string>();
      const offered = new Set<string>();
      let step = 0;
      let runId: string | undefined;
      const provider: Provider = {
        id: 'loom-local',
        capabilities: {
          tools: true,
          parallelTools: false,
          vision: false,
          streaming: false,
          promptCache: false,
          systemPrompt: true,
          jsonMode: false,
          reasoning: false,
          maxContext: 200000,
          cacheControl: 'none',
        },
        stream() {
          throw new Error('Unexpected streaming request');
        },
        async complete(request): Promise<Response> {
          const base = { model: request.model, usage: { input: 10, output: 10 } };
          const finish = (text: string): Response => ({
            ...base,
            stopReason: 'end_turn',
            content: [{ type: 'text', text }],
          });
          const call = (name: string, input: Record<string, unknown>): Response => ({
            ...base,
            stopReason: 'tool_use',
            content: [{ type: 'tool_use', id: `step-${step}`, name, input }],
          });
          if (step === 0) for (const tool of request.tools ?? []) offered.add(tool.name);
          const last = resultText(request, `step-${step}`);
          replies.set(`step-${step}`, last);
          switch (++step) {
            case 1:
              return call('loom_inspect', { ref: 'bundled:implement-review' });
            case 2:
              return call('loom_search', { query: 'repeat-check', limit: 1 });
            case 3:
              return call('loom_inspect', { ref: last.match(/bundled:repeat-check/)?.[0] });
            case 4:
              return call('loom_run', {
                ref: 'bundled:repeat-check',
                revision: last.match(/\b[a-f0-9]{16}\b/)?.[0],
                requestId: 'loop-check',
                inputs: { command: 'exit 7' },
              });
            case 5:
              runId = last.match(/lr_\d{14}_[a-f0-9]{6}/)?.[0];
              return call('loom_status', runId ? { runId, waitMs: 30000 } : {});
            case 6:
              return runId ? call('loom_result', { runId }) : finish('No launch');
            default:
              return finish(last.includes('failed') ? 'Check failed' : 'Missing evidence');
          }
        },
      };
      const session = await new DefaultSessionStore({
        dir: join(root, 'sessions'),
        projectRoot,
      }).create({ id: '', model: 'local', provider: provider.id });
      try {
        const prompts: string[] = [];
        const context = new Context({
          systemPrompt: [{ type: 'text', text: 'Review checks before running.' }],
          provider,
          session,
          signal: AbortSignal.timeout(45000),
          tokenCounter: container.resolve(TOKENS.TokenCounter),
          cwd: projectRoot,
          projectRoot,
          model: 'local',
          agentId: 'leader',
          tools: tools.listForProvider(),
          userInputAwaiter: async (request) => {
            prompts.push(request.description ?? '');
            return {
              requestId: request.id,
              status: 'submitted',
              answers: [
                { questionId: 'decision', selectedOptionIds: [answer], usedRecommendation: false },
              ],
            };
          },
        });
        const agent = new Agent({
          container,
          tools,
          events,
          providers: new ProviderRegistry(),
          context,
          pipelines: createDefaultPipelines(),
          maxIterations: 8,
          toolExecutor: new ToolExecutor(tools, {
            permissionPolicy: container.resolve(TOKENS.PermissionPolicy),
            secretScrubber: container.resolve(TOKENS.SecretScrubber),
            events,
            iterationTimeoutMs: 40000,
            perIterationOutputCapBytes: 100000,
          }),
        });
        const result = await agent.run(
          'Compare the project checks, then ask before running repeat-check with exit 7.',
        );
        expect(result.status).toBe('done');
        for (const name of [
          'loom_search',
          'loom_inspect',
          'loom_run',
          'loom_status',
          'loom_result',
        ])
          expect(offered.has(name), name).toBe(true);
        expect(replies.get('step-1')).toContain('bun run build');
        expect(replies.get('step-1')).toContain('does not test your changes');
        expect(replies.get('step-1')).toContain('git status --short');
        expect(replies.get('step-1')).not.toContain('PRIVATE-BODY');
        expect(replies.get('step-2')).toContain('bundled:repeat-check');
        expect(replies.get('step-3')).toMatch(/\b[a-f0-9]{16}\b/);
        expect(prompts).toEqual([expect.stringContaining('exit 7')]);
        if (answer === 'no') {
          expect(replies.get('step-4')).toContain('No explicit confirmation');
          expect(replies.get('step-5')).toContain('runs');
          expect(replies.get('step-5')).not.toContain('lr_');
          expect(result.finalText).toContain('No launch');
        } else {
          expect(runId).toBeDefined();
          expect(replies.get('step-5')).toContain('success');
          expect(replies.get('step-6')).toContain('"outcome":"failed"');
          expect(replies.get('step-6')).toContain('"exitCode":7');
          expect(result.finalText).toContain('Check failed');
        }
      } finally {
        await session.close();
      }
    } finally {
      vi.unstubAllEnvs();
      await rm(root, { recursive: true, force: true, maxRetries: 5 });
    }
  },
  60000,
);
