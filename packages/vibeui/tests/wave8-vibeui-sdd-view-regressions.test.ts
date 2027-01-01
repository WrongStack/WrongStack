import { describe, expect, it } from 'vitest';
import { EMPTY_SDD_VIEW, reduceSddFrame } from '../src/lib/sdd-view.js';

describe('Wave 8 VibeUI regressions (F1099)', () => {
  it('F1099: reduceSddFrame guards Object.prototype runId in sdd.board.review_result', () => {
    const view = {
      ...EMPTY_SDD_VIEW,
      pending: { t1: { runId: 'toString', decision: 'accept', taken: false } },
    };
    expect(() =>
      reduceSddFrame(
        view as never,
        {
          type: 'sdd.board.review_result',
          payload: { taskId: 't1', ok: true },
        } as never,
      ),
    ).not.toThrow();
  });
});
