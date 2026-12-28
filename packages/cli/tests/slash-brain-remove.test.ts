import { createBrainRuntime } from '@wrongstack/core/execution';
import { describe, expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

describe('/brain models remove', () => {
  it.each([
    { models: ['a/y', 'b/x'], target: 'b/x', remaining: ['a/y'] },
    { models: ['x', 'b/x'], target: 'b/x', remaining: ['x'] },
    { models: ['router/b/x', 'b/x'], target: 'b/x', remaining: ['router/b/x'] },
    { models: ['x', 'a/y'], target: 'b/x', remaining: null },
    { models: ['router/b/x', 'a/y'], target: 'b/x', remaining: null },
    { models: ['a/y', 'b/x'], target: 'x', remaining: ['a/y'] },
  ])(
    'matches $target in $models without removing a different ref',
    async ({ models, target, remaining }) => {
      const persist = vi.fn(async () => {});
      const brainRuntime = createBrainRuntime({
        initialConfig: { models },
        defaultProviderId: 'a',
        sessionProvider: vi.fn(),
        sessionModel: () => 'main',
        resolveProvider: () => null,
        persist,
      });
      try {
        const renderer: SlashCommandContext['renderer'] = {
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
        };
        const cmd = buildBrainCommand({ brainRuntime, renderer } as SlashCommandContext);
        const result = await cmd.run(`models remove ${target}`);
        expect(brainRuntime.getConfig().models).toEqual(remaining ?? models);
        if (remaining) {
          expect(persist).toHaveBeenCalledWith(expect.objectContaining({ models: remaining }));
        } else {
          expect(result?.message).toContain('No pool entry matches');
          expect(persist).not.toHaveBeenCalled();
        }
      } finally {
        brainRuntime.dispose();
      }
    },
  );
});
