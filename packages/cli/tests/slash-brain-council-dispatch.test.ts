import { createBrainRuntime } from '@wrongstack/core/execution';
import { expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

it('only saves registered numeric council commands', async () => {
  const persist = vi.fn(async () => {});
  const brainRuntime = createBrainRuntime({
    initialConfig: undefined,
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
    await cmd.run('council timeout 2000');
    expect(brainRuntime.getSnapshot().council.perCallTimeoutMs).toBe(2000);
    expect(persist).toHaveBeenCalledTimes(1);
    for (const args of ['unknown 2000', 'constructor 2000', 'constructor']) {
      const result = await cmd.run(`council ${args}`);
      expect(persist).toHaveBeenCalledTimes(1);
      expect(result?.message).toContain('Unknown council subcommand');
    }
  } finally {
    brainRuntime.dispose();
  }
});
