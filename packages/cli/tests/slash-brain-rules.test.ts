import { createBrainRuntime } from '@wrongstack/core/execution';
import { expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

it.each(['first', '--help'])('refuses to clear all rules with extra argument %s', async (arg) => {
  const persist = vi.fn(async () => {});
  const then = { action: 'answer', text: 'yes' } as const;
  const brainRuntime = createBrainRuntime({
    initialConfig: {
      rules: ['first', 'second'].map((id) => ({ id, when: { question: id }, then })),
    },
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
    const result = await cmd.run(`rules clear ${arg}`);
    expect(persist).not.toHaveBeenCalled();
    expect(brainRuntime.getSnapshot().rules.map((r) => r.id)).toEqual(['first', 'second']);
    expect(result?.message).toContain('Usage: /brain rules clear');
    await cmd.run('rules CLEAR  ');
    expect(brainRuntime.getSnapshot().rules).toEqual([]);
    expect(persist).toHaveBeenCalledTimes(1);
  } finally {
    brainRuntime.dispose();
  }
});
