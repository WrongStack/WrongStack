import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoomError } from '../src/errors.js';
import type { LoomEvent } from '../src/journal/events.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const signal = () => new AbortController().signal;

const FLAKY = `loom: 1
id: flaky
nodes:
  prepare: { type: set, vars: { ready: true } }
  build: { type: agent, profile: "bundled:implementer", prompt: "build it" }
  verify: { type: check, run: "verify" }
edges:
  - prepare -> build -> verify
  - { from: verify, to: end.success, when: "verify.ok" }
  - { from: verify, to: end.failure, when: else }
`;

describe('retry', () => {
  it('reopens a run at the node that failed and keeps earlier results', async () => {
    await box.library.save('pipeline', 'user', 'flaky', FLAKY);
    let failBuild = true;
    const agent = new FakeAgent(() =>
      failBuild ? { status: 'error', finalText: '', error: 'provider down' } : done('built'),
    );
    const shell = fakeShell(() => exit(0));
    const events: LoomEvent[] = [];
    const engine = engineFor(box, agent, shell.runner, {}, events);
    const first = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    expect(first.status).toBe('failure');

    failBuild = false;
    expect(await engine.retry(first.runId, undefined, 'tester')).toBe('build');
    const again = await engine.drive(first.runId, signal());
    expect(again.status).toBe('success');
    // `prepare` ran once; `build` ran twice (attempt 2 after the retry).
    expect(events.filter((e) => e.type === 'node.started' && e.node === 'prepare')).toHaveLength(1);
    expect(again.state.attempts['build']).toBe(2);
    expect(again.state.vars['ready']).toBe(true);
    expect(events.some((e) => e.type === 'run.retried' && e.by === 'tester')).toBe(true);
    expect((await box.runs.readMeta(first.runId)).status).toBe('success');
  });

  it('re-runs the last node when the run failed on a guard, or a named node', async () => {
    await box.library.save('pipeline', 'user', 'flaky', FLAKY);
    let verifyCode = 1;
    const shell = fakeShell(() => exit(verifyCode));
    const engine = engineFor(box, new FakeAgent(() => done('built')), shell.runner);
    const first = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    expect(first.status).toBe('failure');
    expect(await engine.retry(first.runId, undefined, 'me')).toBe('verify');
    verifyCode = 0;
    expect((await engine.drive(first.runId, signal())).status).toBe('success');

    const second = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    expect(second.status).toBe('success');
    await expect(engine.retry(second.runId, undefined, 'me')).rejects.toThrow(
      /only failed or cancelled/,
    );
    verifyCode = 1;
    const third = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    await expect(engine.retry(third.runId, 'nope', 'me')).rejects.toBeInstanceOf(LoomError);
    expect(await engine.retry(third.runId, 'prepare', 'me')).toBe('prepare');
  });
});

const GATED = `loom: 1
id: gated-skip
nodes:
  verify:
    type: check
    run: "verify"
    onError: fail
  review:
    type: agent
    profile: "bundled:reviewer"
    prompt: "review"
    output: { type: object, required: [verdict], properties: { verdict: { enum: [pass, fix] } } }
edges:
  - verify -> review
  - { from: review, to: end.success, when: "review.ok && review.output.verdict == 'pass'" }
  - { from: review, to: end.failure, when: else }
`;

describe('skip', () => {
  it('continues past a failed node with the value a person gave', async () => {
    await box.library.save('pipeline', 'user', 'gated-skip', GATED);
    const agent = new FakeAgent(() => ({ status: 'error', finalText: '', error: 'provider down' }));
    const events: LoomEvent[] = [];
    const engine = engineFor(box, agent, fakeShell(() => exit(0)).runner, {}, events);
    const first = await engine.start({ pipeline: { ref: 'gated-skip' }, inputs: {} }, signal());
    expect(first.status).toBe('failure');

    await expect(engine.skip(first.runId, undefined, { verdict: 'maybe' }, 'me')).rejects.toThrow(
      /output schema/,
    );
    expect(await engine.skip(first.runId, undefined, { verdict: 'pass' }, 'me')).toBe('review');
    const again = await engine.drive(first.runId, signal());
    expect(again.status).toBe('success');
    expect(again.state.nodes['review']?.output).toEqual({ verdict: 'pass' });
    expect(events.filter((e) => e.type === 'node.started' && e.node === 'review')).toHaveLength(1);
    expect(events.some((e) => e.type === 'run.skipped' && e.by === 'me')).toBe(true);

    await expect(engine.skip(first.runId, undefined, {}, 'me')).rejects.toThrow(
      /only failed or cancelled/,
    );
  });
});

describe('stale cancel requests (F3027)', () => {
  it('a cancel requested for a run that then ended does not cancel its retry', async () => {
    await box.library.save('pipeline', 'user', 'flaky', FLAKY);
    let failBuild = true;
    const agent = new FakeAgent(() =>
      failBuild ? { status: 'error', finalText: '', error: 'provider down' } : done('built'),
    );
    const shell = fakeShell(() => exit(0));
    const engine = engineFor(box, agent, shell.runner);
    const other = engineFor(box, agent, shell.runner);
    let requested: Promise<string> | null = null;
    const opts = (engine as unknown as { opts: { onEvent?: (id: string, e: LoomEvent) => void } })
      .opts;
    opts.onEvent = (id, e) => {
      // Another process asks to cancel while this one still drives the run.
      if (e.type === 'node.finished' && e.node === 'build' && !requested)
        requested = other.cancel(id);
    };
    const first = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    expect(await requested).toBe('requested');
    expect(first.status).toBe('failure');
    failBuild = false;
    await engine.retry(first.runId, undefined, 'me');
    expect((await engine.drive(first.runId, signal())).status).toBe('success');
  });

  it('a cancel requested after the retry still cancels', async () => {
    await box.library.save('pipeline', 'user', 'flaky', FLAKY);
    const agent = new FakeAgent(() => ({ status: 'error', finalText: '', error: 'provider down' }));
    const engine = engineFor(box, agent, fakeShell(() => exit(0)).runner);
    const first = await engine.start({ pipeline: { ref: 'flaky' }, inputs: {} }, signal());
    await engine.retry(first.runId, undefined, 'me');
    await box.runs.requestControl(first.runId, 'cancel');
    expect((await engine.drive(first.runId, signal())).status).toBe('cancelled');
  });
});
