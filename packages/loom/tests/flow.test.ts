import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { LoomEvent } from '../src/journal/events.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const signal = () => new AbortController().signal;
const shell = () =>
  fakeShell((req) => exit(req.command.includes('fail') ? 1 : 0, req.command)).runner;

const GATED = `loom: 1
id: gated
inputs:
  title: { type: string, default: release }
nodes:
  ask:
    type: approval
    message: "Ship {{ inputs.title }}?"
    options: [ship, hold]
  shipped: { type: set, vars: { result: shipped } }
  held: { type: set, vars: { result: held } }
edges:
  - { from: ask, to: shipped, when: "ask.output.choice == 'ship'" }
  - { from: ask, to: held, when: else }
output:
  result: "{{ vars.result }}"
  by: "{{ ask.output.by }}"
`;

const CHILD = `loom: 1
id: child
inputs:
  n: { type: integer, required: true }
nodes:
  work: { type: check, run: "{{ inputs.n == 3 ? 'fail' : 'echo ok' }} {{ inputs.n }}" }
edges:
  - { from: work, to: end.success, when: "work.ok" }
  - { from: work, to: end.failure, when: else }
output:
  doubled: "{{ inputs.n * 2 }}"
`;

async function save(id: string, text: string) {
  await box.library.save('pipeline', 'user', id, text);
}

describe('approval nodes', () => {
  it('parks the run, lists it, and continues with the chosen branch', async () => {
    await save('gated', GATED);
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const first = await engine.start({ pipeline: { ref: 'gated' }, inputs: {} }, signal());
    expect(first.status).toBe('waiting');
    expect((await box.runs.readMeta(first.runId)).status).toBe('waiting');
    const pending = await engine.pendingApprovals();
    expect(pending).toHaveLength(1);
    expect(pending[0]?.request).toMatchObject({
      node: 'ask',
      message: 'Ship release?',
      options: ['ship', 'hold'],
    });

    // Driving again without a decision stays parked and adds no events.
    const before = (await box.runs.events(first.runId)).length;
    expect((await engine.drive(first.runId, signal())).status).toBe('waiting');
    expect((await box.runs.events(first.runId)).length).toBe(before);

    await expect(engine.resolveApproval(first.runId, 'maybe', 'me')).rejects.toThrow(
      /not one of ship, hold/,
    );
    const root = await engine.resolveApproval(first.runId, 'ship', 'ersin');
    expect(root).toBe(first.runId);
    const final = await engine.drive(root, signal());
    expect(final.status).toBe('success');
    expect(final.state.output).toEqual({ result: 'shipped', by: 'ersin' });
    expect((await box.runs.readMeta(root)).output).toEqual({ result: 'shipped', by: 'ersin' });
    await expect(engine.resolveApproval(root, 'ship', 'me')).rejects.toThrow(/not waiting/);
  });

  it('decides by itself on timeout, or fails the node without onTimeout', async () => {
    let now = Date.parse('2026-12-05T10:00:00Z');
    const clock = { now: () => new Date(now) };
    await save(
      'timed',
      GATED.replace(
        'options: [ship, hold]',
        'options: [ship, hold]\n    timeoutMs: 60000\n    onTimeout: hold',
      ).replace('id: gated', 'id: timed'),
    );
    const engine = engineFor(box, new FakeAgent(() => done('')), shell(), clock);
    const run = await engine.start({ pipeline: { ref: 'timed' }, inputs: {} }, signal());
    expect(run.status).toBe('waiting');
    now += 61_000;
    const decided = await engine.drive(run.runId, signal());
    expect(decided.status).toBe('success');
    expect(decided.state.output).toEqual({ result: 'held', by: 'timeout' });

    await save(
      'strict',
      GATED.replace('options: [ship, hold]', 'options: [ship, hold]\n    timeoutMs: 1000').replace(
        'id: gated',
        'id: strict',
      ),
    );
    const strict = await engine.start({ pipeline: { ref: 'strict' }, inputs: {} }, signal());
    now += 5_000;
    const failed = await engine.drive(strict.runId, signal());
    expect(failed.status).toBe('failure');
    expect(failed.error?.message).toMatch(/approval in time/);
  });
});

describe('pipeline and map nodes', () => {
  it('runs a child pipeline and exposes its output', async () => {
    await save('child', CHILD);
    const parent = `loom: 1
id: parent
nodes:
  sub: { type: pipeline, ref: child, with: { n: 4 } }
  after: { type: set, vars: { got: "{{ sub.output.output.doubled }}" } }
edges:
  - sub -> after
`;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const outcome = await engine.start(
      { pipeline: { text: parent, label: 'parent' }, inputs: {} },
      signal(),
    );
    expect(outcome.status).toBe('success');
    expect(outcome.state.vars['got']).toBe(8);
    const childId =
      (outcome.state.nodes['sub']?.output as { runId?: string } | undefined)?.runId ?? '';
    const childMeta = await box.runs.readMeta(childId);
    expect(childMeta.parent).toMatchObject({ runId: outcome.runId, node: 'sub', index: 0 });
    expect(childMeta.trigger.kind).toBe('pipeline');
    expect(await engine.rootOf(childId)).toBe(outcome.runId);
  });

  it('shares the remaining budget across parallel children and counts their cost once', async () => {
    await save(
      'work',
      `loom: 1
id: work
nodes:
  review: { type: agent, profile: bundled:reviewer, prompt: review }
`,
    );
    const agent = new FakeAgent(() => done('ok', undefined, 0.25));
    const engine = engineFor(box, agent, shell());
    const text = `loom: 1
id: parent
nodes:
  each: { type: map, items: "{{ [1, 2] }}", pipeline: work, concurrency: 2 }
  finish: { type: pipeline, ref: work }
edges:
  - each -> finish
`;
    const result = await engine.start(
      { pipeline: { text, label: 'parent' }, inputs: {}, limits: { maxCostUsd: 2 } },
      signal(),
    );
    expect(result.status).toBe('success');
    expect(agent.requests.map((r) => r.maxCostUsd)).toEqual([1, 1, 1.5]);
    expect(result.state.costUsd).toBe(0.75);
    expect((await box.runs.readMeta(result.runId)).totals?.costUsd).toBe(0.75);
  });

  it('maps over items with bounded concurrency, keeps order, and fails on a failed child', async () => {
    await save('child', CHILD);
    const events: LoomEvent[] = [];
    const parent = (items: string) => `loom: 1
id: fan
nodes:
  each:
    type: map
    items: "{{ ${items} }}"
    pipeline: child
    concurrency: 2
    with: { n: "{{ item }}" }
`;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell(), {}, events);
    const ok = await engine.start(
      { pipeline: { text: parent('[1, 2, 4]'), label: 'fan' }, inputs: {} },
      signal(),
    );
    expect(ok.status).toBe('success');
    const outputs = ok.state.nodes['each']?.output as {
      status: string;
      output: { doubled: number };
    }[];
    expect(outputs.map((o) => o.output.doubled)).toEqual([2, 4, 8]);
    const parentSeqs = events.filter((e) => e.type === 'node.child').map((e) => e.seq);
    expect(new Set(parentSeqs).size).toBe(3);

    const bad = await engine.start(
      { pipeline: { text: parent('[1, 3]'), label: 'fan' }, inputs: {} },
      signal(),
    );
    expect(bad.status).toBe('failure');
    expect(bad.error?.message).toMatch(/1 of 2 child run\(s\) did not succeed/);
  });

  it('a waiting child parks the parent; approving it resumes from the root', async () => {
    await save('gated', GATED);
    const parent = `loom: 1
id: outer
nodes:
  inner: { type: pipeline, ref: gated }
output:
  result: "{{ inner.output.output.result }}"
`;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const outer = await engine.start(
      { pipeline: { text: parent, label: 'outer' }, inputs: {} },
      signal(),
    );
    expect(outer.status).toBe('waiting');
    const [pending] = await engine.pendingApprovals();
    expect(pending?.runId).not.toBe(outer.runId);
    const root = await engine.resolveApproval(pending?.runId as string, 'hold', 'me');
    expect(root).toBe(outer.runId);
    const final = await engine.drive(root, signal());
    expect(final.status).toBe('success');
    expect(final.state.output).toEqual({ result: 'held' });
  });

  it('creates a journalled child that the engine died before creating', async () => {
    await save('child', CHILD);
    const parent = `loom: 1\nid: p\nnodes:\n  sub: { type: pipeline, ref: child, with: { n: 1 } }\n`;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const meta = await engine.create({ pipeline: { text: parent, label: 'p' }, inputs: {} });
    const at = new Date().toISOString();
    const childRunId = 'lr_20261205000000_aaaaaa';
    await box.runs.append(meta.runId, { seq: 1, at, type: 'run.started', inputs: {} });
    await box.runs.append(meta.runId, {
      seq: 2,
      at,
      type: 'node.started',
      node: 'sub',
      attempt: 1,
    });
    await box.runs.append(meta.runId, {
      seq: 3,
      at,
      type: 'node.child',
      node: 'sub',
      attempt: 1,
      index: 0,
      childRunId,
    });
    const outcome = await engine.drive(meta.runId, signal());
    expect(outcome.status).toBe('success');
    expect((outcome.state.nodes['sub']?.output as { runId?: string } | undefined)?.runId).toBe(
      childRunId,
    );
    expect((await box.runs.readMeta(childRunId)).status).toBe('success');
  });

  it('cancelling a parent cancels its open child', async () => {
    await save('gated', GATED);
    const parent = `loom: 1\nid: outer\nnodes:\n  inner: { type: pipeline, ref: gated }\n`;
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const outer = await engine.start(
      { pipeline: { text: parent, label: 'outer' }, inputs: {} },
      signal(),
    );
    const childId = (await engine.pendingApprovals())[0]?.runId as string;
    await engine.cancel(outer.runId);
    expect((await box.runs.readMeta(outer.runId)).status).toBe('cancelled');
    expect((await box.runs.readMeta(childId)).status).toBe('cancelled');
  });

  it('rejects a map whose items are not a list', async () => {
    await save('child', CHILD);
    const text = `loom: 1\nid: m\nnodes:\n  each: { type: map, items: "{{ 'nope' }}", pipeline: child }\n`;
    const outcome = await engineFor(box, new FakeAgent(() => done('')), shell()).start(
      { pipeline: { text, label: 'm' }, inputs: {} },
      signal(),
    );
    expect(outcome.error?.message).toMatch(/not a list/);
  });
});

describe('map child that cannot start (F3039)', () => {
  it('starts no further child once a child failed to start', async () => {
    const { runMapNode } = await import('../src/engine/nodes/flow.js');
    const ensured: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let bStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      bStarted = resolve;
    });
    const ctx = {
      id: 'm',
      scope: { list: ['a', 'b', 'c'] },
      signal: new AbortController().signal,
      node: { type: 'map', items: '{{ list }}', pipeline: 'child', concurrency: 2 },
      children: {
        ensure: async (index: number) => {
          const item = ['a', 'b', 'c'][index] as string;
          ensured.push(item);
          if (item === 'a') throw new Error('child pipeline not found');
          return item;
        },
        drive: async (id: string) => {
          if (id === 'b') {
            bStarted();
            await gate;
          }
          return { runId: id, status: 'success', output: {}, vars: {} };
        },
      },
    };
    const result = runMapNode(ctx as never).then(
      () => 'ok',
      (err: Error) => err.message,
    );
    await started;
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
    release();
    expect(await result).toBe('child pipeline not found');
    for (let i = 0; i < 20; i += 1) await new Promise((r) => setImmediate(r));
    expect(ensured).toEqual(['a', 'b']);
  });
});
