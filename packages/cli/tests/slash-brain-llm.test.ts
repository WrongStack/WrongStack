import { createBrainRuntime } from '@wrongstack/core/execution';
import { expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

it('shows the model ceiling before setting and after clearing the LLM token cap', async () => {
  const brainRuntime = createBrainRuntime({
    initialConfig: undefined,
    defaultProviderId: 'a',
    sessionProvider: vi.fn(),
    sessionModel: () => 'main',
    resolveProvider: () => null,
    persist: async () => {},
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
    const cap = async () =>
      (await cmd.run('llm'))?.message?.split('\n').find((line) => line.includes('maxTokens'));
    const ceiling = "default (model's ceiling)";
    expect(await cap()).toContain(ceiling);
    await cmd.run('llm maxtokens 512');
    expect(await cap()).toContain('512');
    expect((await cmd.run('llm maxtokens default'))?.message).toContain(ceiling);
    expect(await cap()).toContain(ceiling);
  } finally {
    brainRuntime.dispose();
  }
});
