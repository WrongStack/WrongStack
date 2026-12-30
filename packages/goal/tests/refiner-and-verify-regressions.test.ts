import type { Provider } from '@wrongstack/contracts/types';
import { describe, expect, it, vi } from 'vitest';
import { refineGoalWithProvider } from '../src/mission-refinement.js';
import { runCaptured } from '../src/verify-command.js';

describe('goal refiner pre-aborted signal and verify-command timeout regressions', () => {
  it('does not call provider.complete when signal is already aborted', async () => {
    const complete = vi.fn(async () => ({
      content: [{ type: 'text', text: 'REFINED_GOAL:\nDo X\nDELIVERABLES:\n- Y' }],
    }));
    const onOutcome = vi.fn();
    const ac = new AbortController();
    ac.abort();

    const result = await refineGoalWithProvider(
      'do x',
      { id: 'test', complete } as unknown as Provider,
      'm',
      { signal: ac.signal, onOutcome },
    );
    expect(complete).not.toHaveBeenCalled();
    expect(result).toBeNull();
    expect(onOutcome).toHaveBeenCalledWith(expect.objectContaining({ result: 'cancelled' }));
  });

  it('falls back to default timeout when runCaptured receives NaN timeoutMs', async () => {
    const res = await runCaptured(
      process.execPath,
      ['-e', 'setTimeout(() => console.log("ok"), 60)'],
      { cwd: process.cwd(), timeoutMs: Number.NaN },
    );
    expect(res.code).toBe(0);
    expect(res.timedOut).toBeUndefined();
  });
});
