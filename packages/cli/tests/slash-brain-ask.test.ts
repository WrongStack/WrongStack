import type { BrainDecisionRequest } from '@wrongstack/coordination';
import { expect, it, vi } from 'vitest';
import { buildBrainCommand } from '../src/slash-commands/brain.js';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';

it.each(['Compare "a  b" with "a b"', 'Review:\n  if ok:\n    run()'])(
  'preserves whitespace inside the question: %s',
  async (question) => {
    const received: string[] = [];
    const decide = async (request: BrainDecisionRequest) => {
      received.push(request.question);
      return { type: 'answer' as const, text: 'ok' };
    };
    const context: Partial<SlashCommandContext> = {
      brain: { decide },
      renderer: {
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
      },
    };
    const command = buildBrainCommand(context as SlashCommandContext);
    expect((await command.run('ask  '))?.message).toContain('Usage:');
    await command.run(`  ASK  ${question}  `);
    expect(received).toEqual([question]);
  },
);
