import { describe, expect, it } from 'vitest';
import { noticeReducers } from '../src/lib/reducers/notices.js';
import { flattenVibeBranchRows } from '../src/lib/session-branch-model.js';
import { initialState, MAX_MESSAGES, type SessionState } from '../src/lib/session-state.js';

describe('Wave 15A VibeUI regressions (F1239-F1240)', () => {
  it('F1239: flattenVibeBranchRows retains additional roots and detached parent cycles', () => {
    const mk = (id: string, parentBranchId: string | null, forkSeq = 1) => ({
      id,
      name: id,
      parentBranchId,
      forkSeq,
      createdAt: `2026-08-01T00:00:0${forkSeq}.000Z`,
      lastActivityAt: `2026-08-01T00:00:0${forkSeq}.000Z`,
      status: 'active' as const,
      turnCount: 0,
    });

    const rows = flattenVibeBranchRows({
      activeBranchId: 'main',
      headSeq: 0,
      branches: {
        main: mk('main', null, 0),
        alt: mk('alt', null, 1),
        a: mk('a', 'b', 2),
        b: mk('b', 'a', 3),
      },
    });
    expect(rows.map((r) => r.branch.id).sort()).toEqual(['a', 'alt', 'b', 'main']);
  });

  it('F1240: session.persistence notices keep unique IDs at MAX_MESSAGES cap', () => {
    const reduce = noticeReducers['session.persistence']!;
    let state: SessionState = {
      ...initialState(),
      messages: Array.from({ length: MAX_MESSAGES }, (_, i) => ({
        id: `seed-${i}`,
        role: 'assistant' as const,
        text: `m-${i}`,
        final: true,
      })),
    };
    const frame = (degraded: boolean) => ({ type: 'session.persistence', payload: { degraded } });
    state = reduce(state, { degraded: true }, frame(true));
    state = reduce(state, { degraded: false }, frame(false));
    state = reduce(state, { degraded: true }, frame(true));
    const ids = state.messages.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
