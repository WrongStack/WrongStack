import type { Container } from '@wrongstack/contracts/kernel/container';
import { TOKENS } from '@wrongstack/contracts/kernel/tokens';
import { type AgentError, isAgentError } from '@wrongstack/contracts/types/errors';
import { isResumableRunFailure } from '@wrongstack/contracts/types/failed-run-resume';
import type {
  Capabilities,
  Provider,
  Request,
  Response,
  StreamEvent,
} from '@wrongstack/contracts/types/provider';
import { ProviderError, StreamHangError } from '@wrongstack/contracts/types/provider';
import type { BuildContext } from '@wrongstack/contracts/types/system-prompt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MockProvider } from '../helpers/mock-provider.js';

import { buildAgent, cleanupTestDirs } from './agent-fixture.js';

describe('Agent — additional coverage', () => {
  let cleanupDirs: string[] = [];
  beforeEach(() => {
    cleanupDirs = [];
  });
  afterEach(async () => {
    await cleanupTestDirs(cleanupDirs);
  });

  it('emits provider.error when retries are exhausted', async () => {
    class AlwaysFailProvider implements Provider {
      readonly id = 'doomed';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      async complete(): Promise<Response> {
        throw new ProviderError('doomed HTTP 400', 400, false, 'doomed', {
          body: { type: 'invalid_request_error', message: 'bad request' },
        });
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }
    const provider = new AlwaysFailProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (ctx as never as { provider: Provider }).provider = provider;

    const errors: Array<{ providerId: string; status: number; description: string }> = [];
    agent.events.on('provider.error', (e) => errors.push(e));

    const result = await agent.run('ping');
    expect(result.status).toBe('failed');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.providerId).toBe('doomed');
    expect(errors[0]?.status).toBe(400);
    expect(errors[0]?.description).toContain('invalid request (400)');
    // A bad request fails the same way on every resend: hosts must not resume.
    expect((errors[0] as { retryable?: boolean } | undefined)?.retryable).toBe(false);
  });

  it('marks a transient provider.error retryable so hosts can resume the run', async () => {
    // provider.error used to say `retryable: false` for every failure, so the
    // TUI took a stream timeout for a permanent error and stopped auto-proceed.
    class OutageProvider implements Provider {
      readonly id = 'outage';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      async complete(): Promise<Response> {
        throw new ProviderError('outage HTTP 503', 503, true, 'outage');
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }
    const provider = new OutageProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (agent as never as { container: Container }).container.override(TOKENS.RetryPolicy, () => ({
      shouldRetry: () => false,
      delayMs: () => 1,
      maxAttempts: () => 1,
    }));
    (ctx as never as { provider: Provider }).provider = provider;

    const errors: Array<{ retryable: boolean }> = [];
    agent.events.on('provider.error', (e) => errors.push(e));

    const result = await agent.run('ping');
    expect(result.status).toBe('failed');
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every((e) => e.retryable === true)).toBe(true);
  });

  it('hands hosts a run result their auto-resume accepts after a stream hang', async () => {
    // REPL, WebUI and VibeUI decide from RunResult.error alone; a hang must
    // arrive there as a recoverable PROVIDER_* failure, a bad request must not.
    const runWith = async (error: () => Error) => {
      const provider = {
        id: 'hang',
        capabilities: {
          tools: false,
          parallelTools: false,
          vision: false,
          streaming: false,
          promptCache: false,
          systemPrompt: true,
          jsonMode: false,
          maxContext: 100_000,
          cacheControl: 'none' as const,
        },
        async complete(): Promise<Response> {
          throw error();
        },
      } as never as MockProvider;
      const { agent, tmp, ctx } = await buildAgent(provider);
      cleanupDirs.push(tmp);
      (agent as never as { container: Container }).container.override(TOKENS.RetryPolicy, () => ({
        shouldRetry: () => false,
        delayMs: () => 1,
        maxAttempts: () => 1,
      }));
      (ctx as never as { provider: Provider }).provider = provider as never as Provider;
      return agent.run('ping');
    };

    const hung = await runWith(
      () =>
        new StreamHangError({
          providerId: 'hang',
          model: 'test-model',
          hangTimeoutMs: 60_000,
          bytesReceived: 0,
          elapsedMs: 60_000,
        }),
    );
    expect(isResumableRunFailure(hung.status, hung.error)).toBe(true);

    const rejected = await runWith(() => new ProviderError('bad HTTP 400', 400, false, 'hang'));
    expect(isResumableRunFailure(rejected.status, rejected.error)).toBe(false);
  });

  it('typed RunResult.error: provider error becomes WrongStackError', async () => {
    class FailProvider implements Provider {
      readonly id = 'fail-prov';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      async complete(): Promise<Response> {
        throw new ProviderError('bad request', 400, false, 'fail-prov');
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }
    const provider = new FailProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (ctx as never as { provider: Provider }).provider = provider;

    const result = await agent.run('ping');
    expect(result.status).toBe('failed');
    // result.error is typed as WrongStackError — ProviderError already extends it
    expect(result.error).toBeDefined();
    expect(result.error?.code).toBe('PROVIDER_INVALID_REQUEST');
    expect(result.error?.subsystem).toBe('provider');
    expect(typeof result.error?.severity).toBe('string');
    expect(typeof result.error?.describe()).toBe('string');
  });

  it('honors ErrorHandler retry decisions instead of treating truthy recovery as a response', async () => {
    class FailsThenSucceedsProvider implements Provider {
      readonly id = 'recoverable';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      calls = 0;
      async complete(req: Request): Promise<Response> {
        this.calls++;
        if (this.calls === 1) {
          throw new ProviderError('context length exceeded', 413, false, 'recoverable');
        }
        return {
          content: [{ type: 'text', text: `ok:${req.model}` }],
          stopReason: 'end_turn',
          usage: { input: 1, output: 1 },
          model: req.model,
        };
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }

    const provider = new FailsThenSucceedsProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (ctx as never as { provider: Provider }).provider = provider;
    (agent as never as { container: Container }).container.override(TOKENS.ErrorHandler, () => ({
      recover: async () => ({
        action: 'retry' as const,
        reason: 'test_retry',
        model: 'fallback-model',
      }),
      classify: () => ({ kind: 'context_overflow' as const, retryable: false }),
    }));

    const result = await agent.run('ping');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('ok:fallback-model');
    expect(provider.calls).toBe(2);
  });

  it('honors ErrorHandler continue decisions as provider responses', async () => {
    class RecoverViaContinueProvider implements Provider {
      readonly id = 'continue-provider';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      calls = 0;
      async complete(): Promise<Response> {
        this.calls++;
        throw new ProviderError('server failed', 500, false, 'continue-provider');
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }

    const provider = new RecoverViaContinueProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (ctx as never as { provider: Provider }).provider = provider;
    (agent as never as { container: Container }).container.override(TOKENS.ErrorHandler, () => ({
      recover: async () => ({
        action: 'continue' as const,
        response: {
          content: [{ type: 'text' as const, text: 'synthetic recovery' }],
          stopReason: 'end_turn' as const,
          usage: { input: 0, output: 0 },
          model: 'test-model',
        },
      }),
      classify: () => ({ kind: 'server' as const, retryable: true }),
    }));

    const result = await agent.run('ping');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('synthetic recovery');
    expect(provider.calls).toBe(1);
  });

  it('honors ErrorHandler fail decisions as terminal failures', async () => {
    class RecoverViaFailProvider implements Provider {
      readonly id = 'fail-provider';
      readonly capabilities: Capabilities = {
        tools: false,
        parallelTools: false,
        vision: false,
        streaming: false,
        promptCache: false,
        systemPrompt: true,
        jsonMode: false,
        maxContext: 100_000,
        cacheControl: 'none',
        reasoning: false,
      };
      async complete(): Promise<Response> {
        throw new ProviderError('server failed', 500, false, 'fail-provider');
      }
      // biome-ignore lint/correctness/useYield: stub
      async *stream(): AsyncIterable<StreamEvent> {
        throw new Error('not used');
      }
    }

    const provider = new RecoverViaFailProvider();
    const { agent, tmp, ctx } = await buildAgent(provider as never as MockProvider);
    cleanupDirs.push(tmp);
    (ctx as never as { provider: Provider }).provider = provider;
    const terminal = new Error('terminal recovery decision');
    (agent as never as { container: Container }).container.override(TOKENS.ErrorHandler, () => ({
      recover: async () => ({ action: 'fail' as const, reason: 'terminal', error: terminal }),
      classify: () => ({ kind: 'server' as const, retryable: false }),
    }));

    const result = await agent.run('ping');
    expect(result.status).toBe('failed');
    expect(result.error?.message).toBe('terminal recovery decision');
  });

  it.each([false, true])(
    'shares concurrent teardown without repeating plugin cleanup (failure=%s)',
    async (fail) => {
      const { agent, ctx, tmp } = await buildAgent(new MockProvider([]));
      cleanupDirs.push(tmp);
      const gate = Promise.withResolvers<void>();
      const entered = Promise.withResolvers<void>();
      const failure = new Error('cleanup failed');
      const cleanup = vi.fn(async () => {
        entered.resolve();
        await gate.promise;
        if (fail) throw failure;
      });
      const lifetimeCleanup = vi.fn();
      ctx.registerAgentHook(lifetimeCleanup);
      await agent.use(
        { name: 'slow-cleanup', apiVersion: '^0.1', setup() {}, teardown: cleanup } as never,
        {} as never,
      );
      try {
        const first = agent.teardown();
        await entered.promise;
        const second = agent.teardown();
        const results = Promise.allSettled([first, second]);
        expect(lifetimeCleanup).not.toHaveBeenCalled();
        gate.resolve();
        const settled = await results;
        expect(cleanup).toHaveBeenCalledTimes(1);
        expect(lifetimeCleanup).toHaveBeenCalledTimes(1);
        expect(settled.map((result) => result.status)).toEqual(
          fail ? ['rejected', 'rejected'] : ['fulfilled', 'fulfilled'],
        );
        if (settled[0]?.status === 'rejected' && settled[1]?.status === 'rejected') {
          expect(settled[0].reason).toBe(settled[1].reason);
          expect(settled[0].reason.cause).toBe(failure);
        }
        // A later cleanup cycle must still handle newly registered hooks.
        const laterCleanup = vi.fn();
        ctx.registerAgentHook(laterCleanup);
        await agent.teardown();
        expect(laterCleanup).toHaveBeenCalledTimes(1);
      } finally {
        gate.resolve();
        await ctx.session.close();
      }
    },
  );

  it('teardown throws a structured AgentError when a plugin teardown fails', async () => {
    const provider = new MockProvider([]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);

    // Register two plugins: the second throws during teardown. Agent.teardown
    // must surface the failure as an AgentError(AGENT_RUN_FAILED) with the
    // first underlying error preserved as `cause`, not as a bare Error.
    const goodTeardown = vi.fn().mockResolvedValue(undefined);
    const badTeardown = vi.fn().mockRejectedValue(new Error('plugin cleanup blew up'));
    await agent.use(
      { name: 'good', apiVersion: '^0.1', setup: () => undefined, teardown: goodTeardown } as never,
      {} as never,
    );
    await agent.use(
      { name: 'bad', apiVersion: '^0.1', setup: () => undefined, teardown: badTeardown } as never,
      {} as never,
    );

    let caught: unknown;
    try {
      await agent.teardown();
    } catch (err) {
      caught = err;
    }
    // Both teardowns ran (bad plugin's error doesn't block good one's cleanup).
    expect(goodTeardown).toHaveBeenCalled();
    expect(badTeardown).toHaveBeenCalled();

    expect(caught).toBeDefined();
    expect(isAgentError(caught)).toBe(true);
    const ae = caught as AgentError;
    expect(ae.code).toBe('AGENT_RUN_FAILED');
    expect(ae.context?.phase).toBe('plugin-teardown');
    expect(ae.context?.failures).toBe(1);
    expect((ae.cause as Error)?.message).toBe('plugin cleanup blew up');
  });

  it('does not permanently wedge on the next run() when prompt refresh throws', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'recovered' }], stopReason: 'end_turn' },
    ]);
    let calls = 0;
    const build = vi.fn(async () => {
      calls++;
      if (calls === 1) throw new Error('prompt builder exploded');
      return [{ type: 'text' as const, text: 'refreshed' }];
    });
    const { agent, tmp } = await buildAgent(provider, [], undefined, {
      refreshSystemPrompt: true,
      systemPromptBuild: build,
    });
    cleanupDirs.push(tmp);

    // First run() fails during prompt refresh — the agent's catch block
    // wraps the error in an AgentError and returns { status: 'failed' }.
    const first = await agent.run('hello');
    expect(first.status).toBe('failed');

    // Second run() must NOT be wedged by _runInProgress still being true.
    const result = await agent.run('hello again');
    expect(result.status).toBe('done');
    expect(result.finalText).toBe('recovered');
    expect(build).toHaveBeenCalledTimes(2);
  });

  it('passes opts.model to the prompt builder instead of ctx.model', async () => {
    // The prompt builder must receive the per-run model override, not the
    // stale ctx.model.  Before the fix, builder.build() was hardcoded to
    // this.ctx.model, so a `/model <x>` override would still build the
    // prompt for the old model.
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn' },
    ]);
    const receivedModels: (string | undefined)[] = [];
    const build = vi.fn(async (ctx: BuildContext) => {
      receivedModels.push(ctx.model);
      return [{ type: 'text' as const, text: 'refreshed' }];
    });
    const { agent, tmp } = await buildAgent(provider, [], undefined, {
      refreshSystemPrompt: true,
      systemPromptBuild: build,
    });
    cleanupDirs.push(tmp);

    // Run with an explicit model override. ctx.model is 'test-model'.
    const result = await agent.run('hello', { model: 'override-model' });
    expect(result.status).toBe('done');
    // The prompt builder must have received 'override-model', not 'test-model'.
    expect(receivedModels).toContain('override-model');
    expect(receivedModels).not.toContain('test-model');
  });

  it('deduplicates burst ContentBlock[] inputs and clears _lastInputHashAt after failed runs (F938)', async () => {
    const provider = new MockProvider([
      { content: [{ type: 'text', text: 'first block response' }], stopReason: 'end_turn' },
      { content: [{ type: 'text', text: 'second block response' }], stopReason: 'end_turn' },
    ]);
    const { agent, tmp } = await buildAgent(provider);
    cleanupDirs.push(tmp);

    const blockInput = [{ type: 'text' as const, text: 'burst block submission' }];
    const first = await agent.run(blockInput);
    const second = await agent.run(blockInput);
    expect(first.status).toBe('done');
    expect(second.status).toBe('done');
    expect(provider.calls).toBe(1);

    const failingProvider = new MockProvider([]);
    vi.spyOn(failingProvider, 'complete').mockRejectedValueOnce(new Error('Fatal provider error'));
    const { agent: failAgent, tmp: tmp2 } = await buildAgent(failingProvider);
    cleanupDirs.push(tmp2);
    const failed = await failAgent.run('will fail');
    expect(failed.status).toBe('failed');
    expect((failAgent as any)._lastInputHash).toBeUndefined();
    expect((failAgent as any)._lastInputHashAt).toBeUndefined();
  });
});
