import { RUN_ANSWER_META_KEY } from '@wrongstack/contracts/types/multi-agent';
import { describe, expect, it } from 'vitest';
import { makeSubagentResultTool } from '../src/subagent-result-tool.js';

const report = {
  summary: 'Nothing to add.',
  findings: [],
  files_examined: [],
  confidence: 0.9,
  suggested_next_steps: [],
};

describe('submitting the same report again (F3410)', () => {
  it('says the report arrived, and ends the run on an identical repeat', async () => {
    const ctx = { meta: {} as Record<string, unknown> };
    const submit = (input: unknown) =>
      makeSubagentResultTool().execute(input as never, ctx as never, {} as never);

    expect(await submit(report)).toMatchObject({
      ok: true,
      next: expect.stringContaining('do not call submit_result again'),
    });
    expect(ctx.meta).not.toHaveProperty(RUN_ANSWER_META_KEY);

    // A corrected report is new information, not a repeat.
    await submit({ ...report, summary: 'One correction.' });
    expect(ctx.meta).not.toHaveProperty(RUN_ANSWER_META_KEY);

    await submit({ ...report, summary: 'One correction.' });
    expect(ctx.meta[RUN_ANSWER_META_KEY]).toBe('One correction.');
  });
});
