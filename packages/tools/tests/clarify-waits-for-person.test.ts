import type { ToolResultBlock } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import { ToolExecutor } from '@wrongstack/core/execution';
import { describe, expect, it, vi } from 'vitest';
import { clarifyTool } from '../src/clarify.js';

/** Run `clarify` through the executor with a ceiling far below the wait. */
async function ask(signal: AbortSignal, answerAfterMs: number): Promise<ToolResultBlock> {
  const executor = new ToolExecutor(
    { get: () => clarifyTool, list: () => [clarifyTool] } as never,
    {
      permissionPolicy: { evaluate: async () => ({ permission: 'auto', source: 'default' }) },
      confirmAwaiter: vi.fn(async () => 'yes' as const),
      secretScrubber: { scrub: (s: string) => s },
      perIterationOutputCapBytes: 200_000,
      maxToolTimeoutMs: 50,
    } as never,
  );
  const ctx = {
    messages: [],
    todos: [],
    meta: {},
    signal,
    session: { id: 's', append: vi.fn() },
    projectRoot: process.cwd(),
    registerAbortHook: () => () => {},
    drainAbortHooks: () => {},
    requestUserInput: (request: { id: string; tabs: { questions: { id: string }[] }[] }) =>
      new Promise((resolve) =>
        setTimeout(
          () =>
            resolve({
              requestId: request.id,
              status: 'submitted',
              answers: [
                {
                  questionId: request.tabs[0]!.questions[0]!.id,
                  selectedOptionIds: [],
                  text: 'the blue one',
                },
              ],
            }),
          answerAfterMs,
        ),
      ),
  } as unknown as Context;
  const batch = await executor.executeBatch(
    [{ type: 'tool_use', id: 't1', name: 'clarify', input: { question: 'Which?', type: 'text' } }],
    ctx,
    'sequential',
  );
  return batch.outputs[0]!.result as ToolResultBlock;
}

describe('clarify', () => {
  it('waits for the person past the general tool time limit', async () => {
    const result = await ask(new AbortController().signal, 300);
    expect(String(result.content)).toContain('the blue one');
    expect(result.is_error).toBeFalsy();
  });

  it('still ends when the run is stopped', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 50);
    const startedAt = Date.now();
    const result = await ask(controller.signal, 10_000).catch((err: Error) => err);
    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(JSON.stringify(result)).not.toContain('the blue one');
  });
});
