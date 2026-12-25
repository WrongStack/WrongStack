import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

describe('Loom audit regressions (F3417, F3418, F3419)', () => {
  it('fails the run when a check node with onError: fail exits non-zero (F3417)', async () => {
    const pipeline = `loom: 1
id: check-fail
nodes:
  verify: { type: check, run: "exit 1", onError: fail }
  deploy: { type: set, vars: { deployed: true } }
edges:
  - verify -> deploy
`;
    await box.library.save('pipeline', 'user', 'check-fail', pipeline);
    const engine = engineFor(box, new FakeAgent(() => done('')), fakeShell(() => exit(1)).runner);
    const out = await engine.start(
      { pipeline: { ref: 'check-fail' }, inputs: {} },
      new AbortController().signal,
    );
    expect(out.status).toBe('failure');
    expect(out.state.vars['deployed']).toBeUndefined();
  });

  it('honors cancel arriving after pause during node wind-down without losing control.json (F3418)', async () => {
    const pipeline = `loom: 1
id: pause-then-cancel
nodes:
  work: { type: check, run: "slow-work" }
  after: { type: set, vars: { done: true } }
edges:
  - work -> after
`;
    await box.library.save('pipeline', 'user', 'pause-then-cancel', pipeline);

    let shellEntered!: () => void;
    const shellEnteredP = new Promise<void>((r) => {
      shellEntered = r;
    });
    let abortSeen!: () => void;
    const abortSeenP = new Promise<void>((r) => {
      abortSeen = r;
    });
    let releaseWindDown!: () => void;
    const windDownGate = new Promise<void>((r) => {
      releaseWindDown = r;
    });

    const shell = fakeShell(async (opts) => {
      shellEntered();
      await new Promise<void>((resolve) => {
        if (opts.signal.aborted) resolve();
        else opts.signal.addEventListener('abort', () => resolve(), { once: true });
      });
      abortSeen();
      await windDownGate;
      return { exitCode: null, timedOut: false, cancelled: true, log: '' };
    }).runner;

    const driver = engineFor(box, new FakeAgent(() => done('')), shell);
    const other = engineFor(box, new FakeAgent(() => done('')), shell);
    const meta = await driver.create({ pipeline: { ref: 'pause-then-cancel' }, inputs: {} });
    const driving = driver.drive(meta.runId, new AbortController().signal);

    await shellEnteredP;
    expect(await other.requestPause(meta.runId)).toBe(true);
    await abortSeenP;
    expect(await other.cancel(meta.runId)).toBe('requested');
    releaseWindDown();

    const out = await driving;
    expect(out.status).toBe('cancelled');
    expect(await box.runs.readControl(meta.runId)).toBeNull();
  }, 15_000);

  it('protects completed child runs of an active/waiting parent from RunStore.prune (F3419)', async () => {
    const child = `loom: 1
id: worker
inputs:
  n: { type: integer, required: true }
nodes:
  work: { type: check, run: "item-{{ inputs.n }}" }
  gate:
    type: approval
    message: "Approve item {{ inputs.n }}?"
    options: [go]
  finish: { type: set, vars: { done: true } }
edges:
  - { from: work, to: finish, when: "inputs.n == 0" }
  - { from: work, to: gate, when: else }
  - { from: gate, to: finish }
output:
  n: "{{ inputs.n }}"
`;
    const parent = `loom: 1
id: parent-map
nodes:
  each:
    type: map
    items: "{{ [0, 1] }}"
    pipeline: worker
    concurrency: 1
    with: { n: "{{ item }}" }
`;
    await box.library.save('pipeline', 'user', 'worker', child);
    await box.library.save('pipeline', 'user', 'parent-map', parent);

    let item0Runs = 0;
    const shell = fakeShell((req) => {
      if (req.command.includes('item-0')) item0Runs++;
      return exit(0, req.command);
    }).runner;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell);
    const sig = new AbortController().signal;

    const parked = await engine.start({ pipeline: { ref: 'parent-map' }, inputs: {} }, sig);
    expect(parked.status).toBe('waiting');
    expect(item0Runs).toBe(1);

    const metas = await box.runs.list();
    const child0 = metas.find((m) => m.parent?.runId === parked.runId && m.status === 'success');
    expect(child0).toBeDefined();

    const pruned = await box.runs.prune({ before: Date.now() + 60_000, keep: 0 });
    expect(pruned.removed).toHaveLength(0);

    const explicit = await box.runs.prune({ before: Date.now() + 60_000, keep: 0 }, [
      child0!.runId,
    ]);
    expect(explicit.removed).toHaveLength(0);
    expect(explicit.failed[0]?.reason).toBe('parent run is active');

    const [pending] = await engine.pendingApprovals();
    const root = await engine.resolveApproval(pending!.runId, 'go', 'tester');
    const finished = await engine.drive(root, sig);
    expect(finished.status).toBe('success');
    expect(item0Runs).toBe(1);

    const afterDone = await box.runs.prune({ before: Date.now() + 60_000, keep: 0 });
    expect(afterDone.removed).toHaveLength(3);
  });
});
