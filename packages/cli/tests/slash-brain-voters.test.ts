import { createBrainRuntime } from '@wrongstack/core/execution';
import { expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

it.each(['w=-1', 'weight=bad', 'w=', 'w=0', 'W=oops:veto'])(
  'rejects %s without replacing the live or saved council',
  async (modifier) => {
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
      await cmd.run('council voters a/x:7b:w=2 b/y');
      const before = brainRuntime.getSnapshot().council.voters;
      expect(before[0]).toMatchObject({ model: 'x:7b', weight: 2 });
      expect(persist).toHaveBeenCalledTimes(1);

      await cmd.run(`council voters a/x:7b:${modifier} b/y`);
      expect(brainRuntime.getSnapshot().council.voters).toEqual(before);
      expect(persist).toHaveBeenCalledTimes(1);
      expect(renderer.writeWarning).toHaveBeenCalled();
    } finally {
      brainRuntime.dispose();
    }
  },
);
