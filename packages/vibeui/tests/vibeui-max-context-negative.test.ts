import { describe, expect, it } from 'vitest';
import { runtimeReducers } from '../src/lib/reducers/runtime';
import { initialState, reduceFrame } from '../src/lib/session';

describe('runtimeReducers["ctx.max_context"] positive guard (F2275)', () => {
  it('preserves existing maxContext when ctx.max_context carries <= 0', () => {
    const state = { maxContext: 128_000, load: 0, tokens: 0, messages: [], prefs: {} } as never;
    const next = runtimeReducers['ctx.max_context']!(state, { maxContext: -500 }, {
      type: 'ctx.max_context',
    } as never);
    expect(next.maxContext).toBe(128_000);
  });
});

describe('runtimeReducers["ctx.pct"] positive guard', () => {
  const started = () =>
    reduceFrame(initialState(), {
      type: 'session.start',
      payload: {
        sessionId: 'one',
        provider: 'account',
        model: 'model',
        maxContext: 128_000,
      },
    });
  const contextPercent = (maxContext: number) =>
    reduceFrame(started(), {
      type: 'ctx.pct',
      payload: { sessionId: 'one', tokens: 1_000, load: 0.01, maxContext },
    });

  it('updates maxContext when ctx.pct carries a positive value', () => {
    expect(contextPercent(64_000).maxContext).toBe(64_000);
  });

  it('preserves existing maxContext when ctx.pct carries a negative value', () => {
    expect(contextPercent(-500).maxContext).toBe(128_000);
  });

  it('preserves existing maxContext when ctx.pct carries zero', () => {
    expect(contextPercent(0).maxContext).toBe(128_000);
  });
});
