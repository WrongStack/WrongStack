import { getEventListeners } from 'node:events';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { applyEvent, initialState } from '../src/journal/replay.js';
import { hasErrors, validatePipeline } from '../src/schema/validate.js';
import type { PipelineDef } from '../src/types.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

describe('Wave 14 Loom regressions (F1227-F1229)', () => {
  let box: Sandbox;
  beforeEach(() => {
    box = sandbox();
  });
  afterEach(() => box.cleanup());

  it('F1227: validatePipeline rejects unbounded cycles formed via loop.onExhausted and loop.onStall', () => {
    const makePipeline = (loop: {
      max: number;
      onExhausted?: string;
      onStall?: string;
    }): PipelineDef => ({
      id: 'loop-cycle',
      loom: 1,
      title: 'Loop Cycle',
      tags: [],
      resume: { orphan: 'wait' },
      entry: 'a',
      inputs: {},
      vars: {},
      triggers: [],
      nodes: {
        a: { type: 'set', vars: { x: '1' } },
        b: { type: 'set', vars: { y: '2' } },
        done: { type: 'set', vars: { z: '3' } },
      },
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a', loop },
        { from: 'done', to: 'end.success' },
      ],
    });

    expect(hasErrors(validatePipeline(makePipeline({ max: 1, onExhausted: 'done' })))).toBe(false);
    expect(hasErrors(validatePipeline(makePipeline({ max: 1, onExhausted: 'a' })))).toBe(true);
    expect(hasErrors(validatePipeline(makePipeline({ max: 2, onStall: 'a' })))).toBe(true);
  });

  it('F1228: LoomEngineCore.drive removes AbortSignal listener on pending cancel control path', async () => {
    const agent = new FakeAgent(() => done(''));
    const shell = fakeShell(() => exit(0, 'ok'));
    const engine = engineFor(box, agent, shell.runner);
    const ac = new AbortController();

    const { runId } = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'cancel-listener-check' },
    });
    await box.runs.requestControl(runId, 'cancel');
    const outcome = await engine.drive(runId, ac.signal);

    expect(outcome.status).toBe('cancelled');
    expect(getEventListeners(ac.signal, 'abort')).toHaveLength(0);
  });

  it('F1229: applyEvent(run.skipped) advances state.attempts monotonically', () => {
    const pipeline: PipelineDef = {
      id: 'skip-attempt',
      loom: 1,
      title: 'Skip Attempt',
      tags: [],
      resume: { orphan: 'wait' },
      entry: 'a',
      inputs: {},
      vars: {},
      triggers: [],
      nodes: { a: { type: 'set', vars: { x: '1' } } },
      edges: [{ from: 'a', to: 'end.success' }],
    };
    const state = initialState(pipeline, {});
    applyEvent(state, {
      seq: 1,
      at: '2026-08-01T00:00:00Z',
      type: 'node.started',
      node: 'a',
      attempt: 1,
    });
    applyEvent(state, {
      seq: 2,
      at: '2026-08-01T00:00:01Z',
      type: 'run.skipped',
      node: 'a',
      by: 'human',
      result: {
        ok: true,
        output: {},
        attempt: 2,
        startedAt: '2026-08-01T00:00:01Z',
        finishedAt: '2026-08-01T00:00:01Z',
      },
    });
    expect(state.attempts['a']).toBe(2);
  });
});
