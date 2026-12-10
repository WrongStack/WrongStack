import type { AttachmentStore } from '@wrongstack/contracts/types';
import type { Agent } from '@wrongstack/core/agent';
import type { SlashCommandRegistry } from '@wrongstack/core/registry';
import { expect, it, vi } from 'vitest';
import type { ReadlineInputReader } from '../src/input-reader.js';
import type { TerminalRenderer } from '../src/renderer.js';
import { runRepl } from '../src/repl.js';

it('preempts the idle mesh wait for typed prompts and resumes it after the user turn', async () => {
  const sequence: string[] = [];
  const readInbox = vi.fn(async () => {
    sequence.push('inbox');
  });
  const standby = vi.fn(async (signal: AbortSignal) => {
    sequence.push('wait');
    await new Promise<void>((resolve) =>
      signal.addEventListener(
        'abort',
        () => {
          sequence.push('preempt');
          resolve();
        },
        { once: true },
      ),
    );
  });
  const run = vi.fn(async () => {
    sequence.push('user');
    return { status: 'done' as const, iterations: 1, finalText: 'ok' };
  });
  const lines = ['hello', 'read your agora-mesh inbox', 'q'];
  await runRepl({
    agora: { standby, readInbox },
    agent: { ctx: {}, run } as unknown as Agent,
    reader: {
      readLine: async () => lines.shift(),
      close: async () => {},
    } as unknown as ReadlineInputReader,
    renderer: {
      write: vi.fn(),
      writeError: vi.fn(),
      writeWarning: vi.fn(),
    } as unknown as TerminalRenderer,
    slashRegistry: {} as SlashCommandRegistry,
    attachments: {
      expand: async (text: string) => [{ type: 'text', text }],
    } as unknown as AttachmentStore,
    banner: false,
  });
  expect(sequence).toEqual([
    'wait',
    'preempt',
    'user',
    'wait',
    'preempt',
    'inbox',
    'user',
    'wait',
    'preempt',
  ]);
  expect(run).toHaveBeenLastCalledWith(
    [{ type: 'text', text: 'read your agora-mesh inbox' }],
    expect.objectContaining({ inputOrigin: 'user' }),
  );
});
