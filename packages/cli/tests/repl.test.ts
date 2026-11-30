import type { AttachmentStore, TokenCounter } from '@wrongstack/contracts/types';
import { AgentError, WrongStackError } from '@wrongstack/contracts/types';
import { MAX_FAILED_RUN_RESUMES } from '@wrongstack/contracts/types/failed-run-resume';
import type { Agent, Context, RunResult, TodoItem } from '@wrongstack/core/agent';
import type { SlashCommandRegistry } from '@wrongstack/core/registry';
import { describe, expect, it, vi } from 'vitest';
import type { ReadlineInputReader } from '../src/input-reader.js';
import type { TerminalRenderer } from '../src/renderer.js';
import { runRepl } from '../src/repl.js';
import { clearSuggestions } from '../src/services/suggestion-store.js';

function makeFakeAgent(overrides: Partial<Agent> = {}): Agent {
  return {
    ctx: {} as Context,
    run: vi.fn(
      async (): Promise<RunResult> => ({ status: 'done', iterations: 1, finalText: 'ok' }),
    ),
    ...overrides,
  } as never as Agent;
}

function makeFakeReader(lines: string[]): ReadlineInputReader {
  let i = 0;
  return {
    // Real readers throw on EOF (Ctrl+D); the REPL relies on that to break
    // its read loop. Returning '' instead would skip-empty and spin forever
    // → V8 heap exhaustion in CI. Throw once the script is exhausted.
    readLine: vi.fn(async () => {
      if (i >= lines.length) throw new Error('EOF');
      return lines[i++] ?? '';
    }),
    close: vi.fn(async () => {}),
  } as never as ReadlineInputReader;
}

function makeFakeRenderer(): TerminalRenderer {
  return {
    write: vi.fn(),
    writeLine: vi.fn(),
    writeBlock: vi.fn(),
    writeToolCall: vi.fn(),
    writeToolResult: vi.fn(),
    writeDiff: vi.fn(),
    writeWarning: vi.fn(),
    writeError: vi.fn(),
    writeInfo: vi.fn(),
    clear: vi.fn(),
    render: vi.fn(),
  } as never as TerminalRenderer;
}

function makeFakeSlashRegistry(): SlashCommandRegistry {
  return {
    dispatch: vi.fn(async () => null),
    register: vi.fn(),
    unregister: vi.fn(),
    list: vi.fn(() => []),
    resolve: vi.fn(),
  } as never as SlashCommandRegistry;
}

function makeFakeAttachmentStore(): AttachmentStore {
  return {
    add: vi.fn(async () => 'fake-id'),
    get: vi.fn(async () => undefined),
    list: vi.fn(() => []),
    remove: vi.fn(async () => {}),
    resolve: vi.fn(),
    clear: vi.fn(async () => {}),
    // expand turns "[pasted #N]" placeholders into ContentBlock[]. For tests
    // we never insert placeholders, so a plain text-block passthrough is
    // sufficient and keeps the InputBuilder.submit path satisfied.
    expand: vi.fn(async (text: string) => [{ type: 'text', text }]),
  } as never as AttachmentStore;
}

function makeFakeTokenCounter(): TokenCounter {
  return {
    reset: vi.fn(),
    add: vi.fn(),
    total: vi.fn(() => ({ input: 100, output: 50, cached: 0 })),
    estimateCost: vi.fn(() => ({ total: 0.01, breakdown: {} })),
    snapshot: vi.fn(),
  } as never as TokenCounter;
}

describe('runRepl', () => {
  it('normalizes complete workflow tags on a typed prompt', async () => {
    const agent = makeFakeAgent();
    await runRepl({
      agent,
      renderer: makeFakeRenderer(),
      reader: makeFakeReader(['Review the importer. :plan: :kanban:\n']),
      slashRegistry: makeFakeSlashRegistry(),
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(agent.run).toHaveBeenCalledWith(
      [{ type: 'text', text: 'Review the importer.\n\n:plan: :kanban:' }],
      expect.objectContaining({ inputOrigin: 'user' }),
    );
  });

  it('prints banner when banner option is true', async () => {
    const agent = makeFakeAgent();
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: true,
    });

    expect(renderer.write).toHaveBeenCalled();
    const firstWrite = (renderer.write as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] ?? '';
    expect(firstWrite).toContain('WrongStack');
  });

  it('dispatches slash commands via registry', async () => {
    const agent = makeFakeAgent();
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['/help\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(slashRegistry.dispatch).toHaveBeenCalledWith('/help', agent.ctx);
  });

  it('runs agent with user input', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'done',
        iterations: 2,
        finalText: 'hello world',
      }),
    );
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(run).toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(expect.any(Array), {
      signal: expect.any(AbortSignal),
      inputOrigin: 'user',
    });
  });

  it('asks before sending an unanchored bare continue and cancels on no', async () => {
    clearSuggestions();
    const run = vi.fn();
    const agent = makeFakeAgent({
      run,
      ctx: { todos: [] as TodoItem[] } as Context,
    });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['continue\n', 'n\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(run).not.toHaveBeenCalled();
    expect(reader.readLine).toHaveBeenCalledWith(expect.stringContaining('Proceed anyway?'));
    const writes = (renderer.write as ReturnType<typeof vi.fn>).mock.calls.map((c) =>
      String(c[0] ?? ''),
    );
    expect(writes.join('')).toContain("'continue' has no anchor");
    expect(writes.join('')).toContain('Cancelled');
  });

  it('marks a todo-grounded bare continue as continuation input', async () => {
    clearSuggestions();
    const run = vi.fn(
      async (): Promise<RunResult> => ({ status: 'done', iterations: 1, finalText: 'done' }),
    );
    const agent = makeFakeAgent({
      run,
      ctx: {
        todos: [{ id: 't1', content: 'Finish verification', status: 'in_progress' }],
      } as Context,
    });

    await runRepl({
      agent,
      renderer: makeFakeRenderer(),
      reader: makeFakeReader(['continue\n', '/exit\n']),
      slashRegistry: makeFakeSlashRegistry(),
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(run).toHaveBeenCalledWith(expect.any(Array), {
      signal: expect.any(AbortSignal),
      inputOrigin: 'continuation',
    });
  });

  it('uses the dynamic supportsVision resolver when routing image blocks', async () => {
    const image = {
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: 'image/png', data: 'AAAA' },
    };
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'done',
        iterations: 1,
        finalText: 'ok',
      }),
    );
    const agent = makeFakeAgent({
      run,
      ctx: {
        provider: { id: 'p', capabilities: { vision: false } },
        model: 'm',
      } as never as Context,
    });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['see this\n']);
    const slashRegistry = makeFakeSlashRegistry();
    const supportsVision = vi.fn(async () => true);

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: {
        ...makeFakeAttachmentStore(),
        expand: vi.fn(async () => [image]),
      } as never as AttachmentStore,
      banner: false,
      supportsVision,
    });

    expect(supportsVision).toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith([image], expect.anything());
  });

  it('skips empty lines without running agent', async () => {
    const run = vi.fn();
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['', '', 'hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(run).toHaveBeenCalledTimes(1);
  });

  it('shows token stats after agent run when tokenCounter provided', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'done',
        iterations: 1,
        finalText: 'result',
      }),
    );
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();
    const tokenCounter = makeFakeTokenCounter();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
      tokenCounter,
      effectiveMaxContext: 200_000,
      getEffectiveMaxContext: () => 1_000_000,
    });

    const writes = (renderer.write as ReturnType<typeof vi.fn>).mock.calls;
    const statsLine = writes.find(
      (c: unknown[]) => String(c[0] ?? '').includes('in:') && String(c[0] ?? '').includes('out:'),
    );
    expect(statsLine).toBeDefined();
    expect(String(statsLine?.[0] ?? '')).toContain('/1.0M');
  });

  it('writes error on agent failure', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'failed',
        error: new AgentError({ message: 'oops', code: 'AGENT_RUN_FAILED' }),
        iterations: 1,
      }),
    );
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(renderer.writeError).toHaveBeenCalledWith(expect.stringContaining('oops'));
  });

  it('writes warning on aborted status', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'aborted',
        iterations: 0,
      }),
    );
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(renderer.writeWarning).toHaveBeenCalledWith('Aborted.');
  });

  it('writes warning on max_iterations', async () => {
    const run = vi.fn(
      async (): Promise<RunResult> => ({
        status: 'max_iterations',
        iterations: 5,
      }),
    );
    const agent = makeFakeAgent({ run });
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['hello\n', '/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(renderer.writeWarning).toHaveBeenCalledWith(expect.stringContaining('max iterations'));
  });

  it('closes reader and returns 0 on /exit', async () => {
    const agent = makeFakeAgent();
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['/exit\n']);
    const slashRegistry = makeFakeSlashRegistry();

    const exitCode = await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(exitCode).toBe(0);
    expect(reader.close).toHaveBeenCalled();
  });

  it('returns 0 on EOF (Ctrl+D)', async () => {
    const agent = makeFakeAgent();
    const renderer = makeFakeRenderer();
    const reader = makeFakeReader(['']);
    const slashRegistry = makeFakeSlashRegistry();

    const exitCode = await runRepl({
      agent,
      renderer,
      reader,
      slashRegistry,
      attachments: makeFakeAttachmentStore(),
      banner: false,
    });

    expect(exitCode).toBe(0);
  });

  // ── Auto-proceed / suggest autonomy tests ────────────────────────────

  describe('autonomy auto-proceed', () => {
    function makeExitRegistry(): SlashCommandRegistry {
      return {
        dispatch: vi.fn(async (cmd: string) => {
          if (cmd === '/exit' || cmd === '/quit') return { exit: true as const };
          return null;
        }),
        register: vi.fn(),
        unregister: vi.fn(),
        list: vi.fn(() => []),
        resolve: vi.fn(),
      } as never as SlashCommandRegistry;
    }

    it('suggest mode displays suggestions without auto-proceeding', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Run tests\n2. Review diff\n</nextsteps>',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'suggest',
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // Key assertion: suggest mode never auto-proceeds.
      // Verify the suggestion text was NOT fed as agent input.
      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts.some((t) => t.includes('Run tests'))).toBe(false);
      // Suggestions were displayed
      const writes = (renderer.write as ReturnType<typeof vi.fn>).mock.calls.map((c: unknown[]) =>
        String(c[0] ?? ''),
      );
      expect(writes.some((w) => w.includes('Suggested next steps'))).toBe(true);
    });

    it('auto mode with validation=true proceeds after countdown', async () => {
      const finalTexts = [
        '<nextsteps>\n1. Run pnpm test\n2. Commit changes\n</nextsteps>',
        '✅ Tests passed. Ready to commit.\n',
      ];
      let turn = 0;
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: finalTexts[turn++] ?? 'done',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // Suggestion fed directly — no validation gate needed in auto mode
      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts.some((t) => t.includes('Run pnpm test'))).toBe(true);
    });

    it('auto mode ignores onValidateAutoProceed — feeds suggestion regardless', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Risky migration\n2. Safe lint\n</nextsteps>',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // The suggestion IS fed — validation gate was removed, auto mode feeds directly
      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts.some((t) => t.includes('Risky migration'))).toBe(true);
    });

    it('auto mode halts repeated prompts before the consecutive cap', async () => {
      // The model emits the same next step after every turn. The repetition
      // guard must stop this targeted loop before the generic cap is reached.
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Keep going\n</nextsteps>',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        autoProceedMaxIterations: 25,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // 1 manual turn + 1 successful automatic feed. The second identical
      // automatic attempt is rejected before agent.run().
      expect(run.mock.calls.length).toBe(2);
      const warns = (renderer.writeWarning as ReturnType<typeof vi.fn>).mock.calls.map((c) =>
        String(c[0] ?? ''),
      );
      expect(warns.some((w) => w.includes('Auto-proceed halted'))).toBe(true);
      expect(warns.some((w) => w.includes('Auto-proceed paused'))).toBe(false);
    });

    it('auto mode with no validator proceeds directly', async () => {
      const finalTexts = ['<nextsteps>\n1. Clean up\n</nextsteps>', 'Done cleaning.\n'];
      let turn = 0;
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: finalTexts[turn++] ?? 'ok',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // Suggestion "Clean up" was auto-fed (no validator → proceeds directly)
      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts.some((t) => t.includes('Clean up'))).toBe(true);
    });

    it('auto mode loops until no more suggestions', async () => {
      const finalTexts = [
        '<nextsteps>\n1. Step one\n2. Step two\n</nextsteps>',
        '<nextsteps>\n1. Step two\n</nextsteps>',
        'No pending actions — everything is up to date.\n',
      ];
      let turn = 0;
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: finalTexts[turn++] ?? 'ok',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // 3 runs: "hello" + auto-proceed "Step one" + auto-proceed "Step two"
      expect(run).toHaveBeenCalledTimes(3);
    });

    it('consumes an auto-proceed suggestion before a turn with empty output', async () => {
      const finalTexts = ['<nextsteps>\n1. Run the focused check\n</nextsteps>', ''];
      let turn = 0;
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: finalTexts[turn++] ?? '',
        }),
      );
      const agent = makeFakeAgent({ run });
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer: makeFakeRenderer(),
        reader: makeFakeReader(['hello\n', '/exit\n']),
        slashRegistry: makeExitRegistry(),
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      expect(run).toHaveBeenCalledTimes(2);
      expect(suggestions).toEqual([]);
      // The auto-proceed feed must carry the parsed suggestion text — a
      // regression that fed an empty prompt (e.g. a stale `<nextsteps>`
      // queue) would still pass the call-count check above, which is
      // exactly the failure mode the TUI hook fix at
      // packages/tui/src/hooks/use-next-steps-auto-submit.ts:57-70 guards
      // against.
      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts.some((t) => t.includes('Run the focused check'))).toBe(true);
      // Indexed check: the suggestion must be the SECOND turn's feed, not
      // swallowed silently. (First turn is the user's "hello".)
      const secondTurnBlocks = (
        run.mock.calls as unknown as Array<[Array<{ text?: string }>]>
      )[1]?.[0];
      expect(secondTurnBlocks?.[0]?.text).toContain('Run the focused check');
    });

    it('auto mode resumes a run a provider killed, with back-off, up to the budget', async () => {
      // Every run dies on a stream timeout: the REPL used to print the error
      // and wait for input. Now it resumes three times, then pauses.
      vi.useFakeTimers();
      try {
        const run = vi.fn(
          async (): Promise<RunResult> => ({
            status: 'failed',
            error: new WrongStackError({
              message: 'stream timeout',
              code: 'PROVIDER_NETWORK_ERROR',
              subsystem: 'provider',
              recoverable: true,
            }),
            iterations: 1,
          }),
        );
        const agent = makeFakeAgent({ run });
        const renderer = makeFakeRenderer();
        const reader = makeFakeReader(['build the app\n', '/exit\n']);
        const done = runRepl({
          agent,
          renderer,
          reader,
          slashRegistry: makeExitRegistry(),
          attachments: makeFakeAttachmentStore(),
          banner: false,
          getAutonomy: () => 'auto',
          autoProceedDelayMs: 0,
          getSuggestions: () => [],
        });
        let settled = false;
        void done.finally(() => {
          settled = true;
        });
        // 15s + 30s + 60s of back-off, stepped so each interval tick runs.
        for (let elapsed = 0; elapsed < 200_000 && !settled; elapsed += 1_000) {
          await vi.advanceTimersByTimeAsync(1_000);
        }
        await done;

        const prompts = run.mock.calls.map((c: unknown[]) =>
          ((c[0] as Array<{ text?: string }>) ?? []).map((b) => b.text ?? '').join(' '),
        );
        expect(prompts).toHaveLength(1 + MAX_FAILED_RUN_RESUMES);
        expect(prompts[1]).toContain('Automatic resume 1 of 3');
        expect(prompts[1]).toContain('stream timeout');
        expect(prompts[3]).toContain('Automatic resume 3 of 3');
        expect(renderer.writeWarning).toHaveBeenCalledWith(
          expect.stringContaining('times in a row'),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('off mode does not auto-proceed', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Run tests\n</nextsteps>',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeFakeSlashRegistry();
      const suggestions: string[] = [];

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'off',
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => suggestions,
      });

      // Only one agent run: user's "hello" input
      expect(run).toHaveBeenCalledTimes(1);
      expect(suggestions).toEqual(['Run tests']);
    });

    it('does not auto-proceed if autonomy turns off before feeding the suggestion', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Run pnpm test\n</nextsteps>',
        }),
      );
      const agent = makeFakeAgent({ run });
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeExitRegistry();
      const suggestions: string[] = [];
      let autonomy = 'auto' as 'auto' | 'off';

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => autonomy,
        autoProceedDelayMs: 0,
        onSuggestionsParsed: (parsed) => {
          suggestions.length = 0;
          if (parsed) suggestions.push(...parsed);
        },
        getSuggestions: () => {
          if (suggestions.length > 0) autonomy = 'off';
          return suggestions;
        },
      });

      const allTexts = run.mock.calls.map((c: unknown[]) => {
        const blocks = c[0] as Array<{ type: string; text?: string }> | undefined;
        return blocks?.map((b) => b.text ?? '').join(' ') ?? '';
      });
      expect(allTexts).not.toContain('Run pnpm test');
    });
  });

  describe('SIGINT — active SDD parallel run', () => {
    // A `/sdd parallel` run blocks the prompt while it awaits completion, so the
    // first Ctrl+C is the only mid-run stop path. The handler must call the
    // active run's stop() and not fall through to "press again to exit".
    it('stops the active SDD run on the first Ctrl+C', async () => {
      const stop = vi.fn();
      const sddRun = { isRunning: () => true, stop } as never;
      const renderer = makeFakeRenderer();
      const slashRegistry = makeFakeSlashRegistry();
      // The (blocking) `/sdd parallel` dispatch synchronously fires SIGINT to
      // mimic the user pressing Ctrl+C mid-run, then resolves.
      (slashRegistry.dispatch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        process.emit('SIGINT');
        return null;
      });
      const reader = makeFakeReader(['/sdd parallel\n']);

      await runRepl({
        agent: makeFakeAgent(),
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'off',
        getSddRun: () => sddRun,
      });

      expect(stop).toHaveBeenCalledTimes(1);
    });

    it('does not throw when no SDD run is active', async () => {
      const renderer = makeFakeRenderer();
      const slashRegistry = makeFakeSlashRegistry();
      (slashRegistry.dispatch as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        process.emit('SIGINT');
        return null;
      });
      const reader = makeFakeReader(['/help\n']);

      await expect(
        runRepl({
          agent: makeFakeAgent(),
          renderer,
          reader,
          slashRegistry,
          attachments: makeFakeAttachmentStore(),
          banner: false,
          getAutonomy: () => 'off',
          getSddRun: () => null,
        }),
      ).resolves.toBeDefined();
    });
  });

  describe('open todos gate on <nextsteps> handling', () => {
    // The runtime gate on ctx.todos is the single source of truth for
    // <nextsteps> suppression: as long as any todo is pending or
    // in_progress, the in-flight task list takes priority over new prompt
    // suggestions, regardless of autonomy mode.

    function makeAgentWithTodos(run: Agent['run'], todos: TodoItem[]): Agent {
      return {
        ctx: { todos } as unknown as Context,
        run,
      } as never as Agent;
    }

    it('does not store parsed <nextsteps> when ctx.todos has a pending item', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Run tests\n2. Commit changes\n</nextsteps>',
        }),
      );
      const agent = makeAgentWithTodos(run, [
        { id: '1', content: 'finish refactor', status: 'in_progress' },
      ]);
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeFakeSlashRegistry();
      let stored: string[] | null = ['stale'];
      const getStored = vi.fn(() => stored);

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'off',
        onSuggestionsParsed: (parsed) => {
          // Mirror what the CLI host does — replace, not append.
          stored = parsed ?? [];
        },
        getSuggestions: getStored as never,
      });

      // The runtime gated the parse on the open todo, so onSuggestionsParsed
      // received null and the store was cleared to []. Without the gate the
      // store would contain ['Run tests', 'Commit changes'].
      expect(stored).toEqual([]);
    });

    it('stores parsed <nextsteps> when ctx.todos is empty', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Run tests\n2. Commit changes\n</nextsteps>',
        }),
      );
      const agent = makeAgentWithTodos(run, []);
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeFakeSlashRegistry();
      let stored: string[] | null = null;

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'off',
        onSuggestionsParsed: (parsed) => {
          stored = parsed ?? [];
        },
        getSuggestions: () => stored ?? [],
      });

      expect(stored).toEqual(['Run tests', 'Commit changes']);
    });

    it('stores parsed <nextsteps> when every todo is completed', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: '<nextsteps>\n1. Open PR\n</nextsteps>',
        }),
      );
      const agent = makeAgentWithTodos(run, [
        { id: '1', content: 'a', status: 'completed' },
        { id: '2', content: 'b', status: 'completed' },
      ]);
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeFakeSlashRegistry();
      let stored: string[] | null = null;

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'off',
        onSuggestionsParsed: (parsed) => {
          stored = parsed ?? [];
        },
        getSuggestions: () => stored ?? [],
      });

      expect(stored).toEqual(['Open PR']);
    });

    it('autonomy suggest mode skips the re-prompt + display when todos are open', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: 'Did some work.',
        }),
      );
      const agent = makeAgentWithTodos(run, [
        { id: '1', content: 'finish refactor', status: 'pending' },
      ]);
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader(['hello\n', '/exit\n']);
      const slashRegistry = makeFakeSlashRegistry();

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'suggest',
        onSuggestionsParsed: () => {},
        getSuggestions: () => [],
      });

      // Only one agent run — the user input. The autonomy re-prompt did
      // not fire because the todo list is still in flight.
      expect(run).toHaveBeenCalledTimes(1);

      // Nothing was written about "Suggested next steps".
      const writes = (renderer.write as ReturnType<typeof vi.fn>).mock.calls.map((c: unknown[]) =>
        String(c[0] ?? ''),
      );
      expect(writes.some((w) => w.includes('Suggested next steps'))).toBe(false);
    });

    it('autonomy auto mode steers once before halting an unchanged todo state', async () => {
      const run = vi.fn(
        async (): Promise<RunResult> => ({
          status: 'done',
          iterations: 1,
          finalText: 'worked on it',
        }),
      );
      const agent = makeAgentWithTodos(run, [
        { id: '1', content: 'finish refactor', status: 'in_progress' },
      ]);
      const renderer = makeFakeRenderer();
      const reader = makeFakeReader([]);
      const slashRegistry = makeFakeSlashRegistry();

      await runRepl({
        agent,
        renderer,
        reader,
        slashRegistry,
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        autoProceedDelayMs: 0,
        onSuggestionsParsed: () => {},
        getSuggestions: () => [],
      });

      // The first todo-grounded turn is fed normally. One unchanged repeat is
      // steered explicitly; a third identical state is halted.
      expect(run.mock.calls.length).toBe(2);
      const prompts = (run.mock.calls as unknown as Array<[Array<{ text?: string }>]>).map(
        (call) => call[0]?.[0]?.text ?? '',
      );
      expect(prompts[0]).toContain('finish refactor');
      expect(prompts[1]).toContain('todo board has not changed');
      // Both the steer and eventual halt are surfaced to the user.
      const warns = (renderer.writeWarning as ReturnType<typeof vi.fn>).mock.calls.map((c) =>
        String(c[0] ?? ''),
      );
      expect(warns.some((w) => w.includes('Todo board unchanged'))).toBe(true);
      expect(warns.some((w) => w.includes('Auto-proceed halted'))).toBe(true);
    });

    it('preserves literal $& and $$ sequences in autonomyNextPrompt suggestion interpolation', async () => {
      const prompts: string[] = [];
      const agent = makeFakeAgent({
        ctx: { todos: [] } as unknown as Context,
        run: vi.fn(async (prompt: unknown): Promise<RunResult> => {
          const text =
            typeof prompt === 'string'
              ? prompt
              : Array.isArray(prompt)
                ? prompt.map((b: { text?: string }) => b.text ?? '').join('')
                : String(prompt);
          prompts.push(text);
          return { status: 'done', iterations: 1, finalText: 'ok' };
        }) as never,
      });

      const literal = 'inspect $& and $$ vars';
      await runRepl({
        agent,
        renderer: makeFakeRenderer(),
        reader: makeFakeReader([]),
        slashRegistry: makeFakeSlashRegistry(),
        attachments: makeFakeAttachmentStore(),
        banner: false,
        getAutonomy: () => 'auto',
        getYolo: () => true,
        getSuggestions: () => (prompts.length === 0 ? ['fallback'] : []),
        getAutoSuggestions: () => [literal],
        autonomyNextPrompt: 'Next: {{suggestion}}',
        autoProceedDelayMs: 0,
        autoProceedMaxIterations: 1,
      });

      expect(prompts[0]).toBe(`Next: ${literal}`);
    });
  });
});
