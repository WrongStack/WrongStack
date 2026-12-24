import { RUN_ANSWER_META_KEY } from '@wrongstack/contracts/types/multi-agent';
import type { Tool } from '@wrongstack/contracts/types/tool';
import { afterEach, describe, expect, it } from 'vitest';
import { MockProvider } from '../helpers/mock-provider.js';
import { buildAgent, cleanupTestDirs } from './agent-fixture.js';

const dirs: string[] = [];
afterEach(async () => cleanupTestDirs(dirs.splice(0)));

describe('a tool that already holds the answer of the run (F3410)', () => {
  it('ends the run after that tool call instead of asking the model again', async () => {
    let calls = 0;
    const submit: Tool = {
      name: 'submit',
      description: 'Submit.',
      permission: 'auto',
      mutating: false,
      inputSchema: { type: 'object' },
      async execute(_input, ctx) {
        calls++;
        if (calls === 2) ctx.meta[RUN_ANSWER_META_KEY] = 'the submitted answer';
        return { ok: true };
      },
    };
    const provider = new MockProvider(
      Array.from({ length: 6 }, (_, i) => ({
        content: [{ type: 'tool_use' as const, id: `t${i}`, name: 'submit', input: {} }],
        stopReason: 'tool_use' as const,
      })),
    );
    const { agent, ctx, tmp } = await buildAgent(provider, [submit]);
    dirs.push(tmp);

    const result = await agent.run('go');

    expect(result).toMatchObject({ status: 'done', finalText: 'the submitted answer' });
    expect(calls).toBe(2);
    // The next run of this agent starts without a leftover answer.
    expect(ctx.meta).not.toHaveProperty(RUN_ANSWER_META_KEY);
  });
});
