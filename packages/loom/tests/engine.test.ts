import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nodeWrites } from '../src/engine/runner.js';
import type { LoomEvent } from '../src/journal/events.js';
import { acquireLease } from '../src/locks/pid-lease.js';
import type { AgentRequest } from '../src/ports.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

const controller = () => new AbortController();

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

function reviewAgent(verdicts: ('pass' | 'fix')[]) {
  let review = 0;
  return new FakeAgent((req) => {
    if (req.node === 'review') {
      const verdict = verdicts[Math.min(review, verdicts.length - 1)];
      review += 1;
      return done('reviewed', { verdict, issues: verdict === 'fix' ? [`issue ${review}`] : [] });
    }
    return done(`implemented ${req.attempt}`);
  });
}

describe('bundled implement-review', () => {
  it('passes on the first round', async () => {
    const agent = reviewAgent(['pass']);
    const shell = fakeShell(() => exit(0, 'all good'));
    const events: LoomEvent[] = [];
    const engine = engineFor(box, agent, shell.runner, {}, events);
    const outcome = await engine.start(
      { pipeline: { ref: 'implement-review' }, inputs: { task: 'Add a README' } },
      controller().signal,
    );

    expect(outcome.status).toBe('success');
    const implement = agent.byNode('implement')[0] as AgentRequest;
    expect(implement.prompt).toContain('Add a README');
    expect(implement.prompt).not.toContain('Feedback from the previous round');
    expect(implement.tools).toContain('edit');
    expect(implement.systemAppend).toContain('implementer step');
    expect(implement.allowSubagents).toBe(false);
    const review = agent.byNode('review')[0] as AgentRequest;
    expect(review.outputSchema).toMatchObject({ required: ['verdict', 'issues'] });
    expect(review.tools).not.toContain('edit');
    expect(review.prompt).toContain('exit code 0');
    expect(shell.requests[0]?.command).toBe('git status --short');
    expect(events.map((e) => e.type)).toEqual([
      'run.started',
      'node.started',
      'node.finished',
      'edge.taken',
      'node.started',
      'node.finished',
      'edge.taken',
      'node.started',
      'node.finished',
      'edge.taken',
      'run.finished',
    ]);
    const meta = await box.runs.readMeta(outcome.runId);
    expect(meta.status).toBe('success');
    expect(meta.totals).toEqual({ costUsd: 0.02, nodeRuns: 3 });
    expect(meta.pipelineRef).toEqual({ tier: 'bundled', id: 'implement-review' });
  });

  it('loops with feedback until the reviewer passes', async () => {
    const agent = reviewAgent(['fix', 'pass']);
    let checks = 0;
    const shell = fakeShell(() => exit(checks++ === 0 ? 1 : 0, 'FAIL tests/a.test.ts'));
    const engine = engineFor(box, agent, shell.runner);
    const outcome = await engine.start(
      {
        pipeline: { ref: 'bundled:implement-review' },
        inputs: { task: 'x', checks: 'bun run test' },
      },
      controller().signal,
    );
    expect(outcome.status).toBe('success');
    const second = agent.byNode('implement')[1] as AgentRequest;
    expect(second.attempt).toBe(2);
    expect(second.prompt).toContain('Feedback from the previous round');
    expect(second.prompt).toContain('issue 1');
    expect(second.prompt).toContain('FAIL tests/a.test.ts');
    expect(outcome.state.traversals).toEqual({ 4: 1 });
  });

  it('fails when the loop bound is exhausted', async () => {
    let n = 0;
    const agent = new FakeAgent((req) =>
      req.node === 'review'
        ? done('r', { verdict: 'fix', issues: [`different ${n++}`] })
        : done('i'),
    );
    const engine = engineFor(box, agent, fakeShell(() => exit(0)).runner);
    const outcome = await engine.start(
      { pipeline: { ref: 'implement-review' }, inputs: { task: 'x', maxFix: 2 } },
      controller().signal,
    );
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.kind).toBe('loop-exhausted');
    expect(agent.byNode('implement')).toHaveLength(3);
  });

  it('stops a loop that makes no progress', async () => {
    const agent = new FakeAgent((req) =>
      req.node === 'review' ? done('r', { verdict: 'fix', issues: ['same'] }) : done('i'),
    );
    const engine = engineFor(box, agent, fakeShell(() => exit(0)).runner);
    const outcome = await engine.start(
      { pipeline: { ref: 'implement-review' }, inputs: { task: 'x', maxFix: 5 } },
      controller().signal,
    );
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.kind).toBe('stalled');
    expect(agent.byNode('implement')).toHaveLength(2);
  });

  it('fails the run when an agent breaks its output schema', async () => {
    const agent = new FakeAgent((req) =>
      req.node === 'review' ? done('r', { verdict: 'maybe' }) : done('i'),
    );
    const outcome = await engineFor(box, agent, fakeShell(() => exit(0)).runner).start(
      { pipeline: { ref: 'implement-review' }, inputs: { task: 'x' } },
      controller().signal,
    );
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.kind).toBe('output-schema');
    expect(outcome.error?.message).toMatch(/verdict/);
  });

  it('rejects missing and unknown inputs', async () => {
    const engine = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner);
    await expect(
      engine.start({ pipeline: { ref: 'implement-review' }, inputs: {} }, controller().signal),
    ).rejects.toThrow(/task: required/);
    await expect(
      engine.start(
        { pipeline: { ref: 'implement-review' }, inputs: { task: 'x', bogus: 1 } },
        controller().signal,
      ),
    ).rejects.toThrow(/bogus: not an input/);
    await expect(
      engine.start(
        { pipeline: { ref: 'implement-review' }, inputs: { task: 'x', maxFix: 'many' } },
        controller().signal,
      ),
    ).rejects.toThrow(/maxFix: expected integer/);
  });
});

const INLINE = (body: string) => `loom: 1\nid: inline\n${body}`;

describe('engine semantics', () => {
  it('fails an agent node by default and continues past a failing check', async () => {
    const agent = new FakeAgent(() => ({ status: 'error', finalText: '', error: 'provider down' }));
    const text = INLINE(`nodes:
  c: { type: check, run: "exit 1" }
  a: { type: agent, profile: bundled:reviewer, prompt: hi }
edges:
  - c -> a
`);
    const outcome = await engineFor(box, agent, fakeShell(() => exit(1)).runner).start(
      { pipeline: { text, label: 'inline' }, inputs: {} },
      controller().signal,
    );
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.message).toMatch(/Node 'a' failed \(agent\): provider down/);
    expect(outcome.state.nodes['c']?.ok).toBe(false);
  });

  it('routes with guards, sets vars and ends at a node without edges', async () => {
    const text = INLINE(`inputs:
  n: { type: integer, default: 2 }
vars:
  start: "{{ inputs.n * 10 }}"
nodes:
  s: { type: set, vars: { doubled: "{{ vars.start * 2 }}" } }
  pick: { type: switch }
  big: { type: set, vars: { label: big } }
  small: { type: set, vars: { label: small } }
edges:
  - s -> pick
  - { from: pick, to: big, when: "vars.doubled > 30" }
  - { from: pick, to: small, when: else }
`);
    const outcome = await engineFor(
      box,
      new FakeAgent(() => done('')),
      fakeShell(() => exit(0)).runner,
    ).start({ pipeline: { text, label: 'inline' }, inputs: { n: '2' } }, controller().signal);
    expect(outcome.status).toBe('success');
    expect(outcome.state.vars).toEqual({ start: 20, doubled: 40, label: 'big' });
  });

  it('fails with no-route when no guard matches', async () => {
    const text = INLINE(`nodes:
  a: { type: switch }
  b: { type: switch }
edges:
  - { from: a, to: b, when: "false" }
`);
    const outcome = await engineFor(
      box,
      new FakeAgent(() => done('')),
      fakeShell(() => exit(0)).runner,
    ).start({ pipeline: { text, label: 'inline' }, inputs: {} }, controller().signal);
    expect(outcome.error?.kind).toBe('no-route');
  });

  it('enforces the run cost budget and passes the remainder to agents', async () => {
    const agent = new FakeAgent(() => done('x', undefined, 0.6));
    const text = INLINE(`budget: { maxCostUsd: 1 }
nodes:
  a: { type: agent, profile: bundled:reviewer, prompt: one }
  b: { type: agent, profile: bundled:reviewer, prompt: two }
  c: { type: agent, profile: bundled:reviewer, prompt: three }
edges:
  - a -> b -> c
`);
    const outcome = await engineFor(box, agent, fakeShell(() => exit(0)).runner).start(
      { pipeline: { text, label: 'inline' }, inputs: {} },
      controller().signal,
    );
    expect(outcome.error?.kind).toBe('budget');
    expect(agent.requests.map((r) => r.maxCostUsd)).toEqual([1, 0.4]);
  });

  it('keeps the tighter launch or pipeline budget after reopening a run', async () => {
    const agent = new FakeAgent(() => done('x', undefined, 0.6));
    const text = INLINE(`budget: { maxCostUsd: 1 }
nodes:
  a: { type: agent, profile: bundled:reviewer, prompt: one }
  b: { type: agent, profile: bundled:reviewer, prompt: two }
edges:
  - a -> b
`);
    const make = () => engineFor(box, agent, fakeShell(() => exit(0)).runner);
    for (const limit of [0.5, 3]) {
      const meta = await make().create({
        pipeline: { text, label: 'inline' },
        inputs: {},
        limits: { maxCostUsd: limit },
      });
      const outcome = await make().drive(meta.runId, controller().signal);
      expect(outcome.status).toBe(limit < 1 ? 'failure' : 'success');
    }
    expect(agent.requests.map((r) => r.maxCostUsd)).toEqual([0.5, 1, 0.4]);
  });

  it('refuses to drive a run another live engine holds', async () => {
    const engine = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner);
    const meta = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'x' },
    });
    const release = await acquireLease(box.runs.lockFile(meta.runId), 'other', {
      isAlive: () => true,
    });
    await expect(engine.drive(meta.runId, controller().signal)).rejects.toThrow(/held by other/);
    await release();
  });

  it('derives write flags', () => {
    expect(nodeWrites({ type: 'agent', profile: 'p', prompt: 'x' })).toBe(true);
    expect(nodeWrites({ type: 'agent', profile: 'p', prompt: 'x', writes: false })).toBe(false);
    expect(nodeWrites({ type: 'check', run: 'x' })).toBe(false);
  });
});

describe('interruption and resume', () => {
  it('resumes an interrupted run and re-runs the open node with a resume note', async () => {
    const ac = controller();
    const first = new FakeAgent(async (req) => {
      await req.onSession?.('sess-live');
      ac.abort();
      return { status: 'cancelled', finalText: '' };
    });
    const engine = engineFor(box, first, fakeShell(() => exit(0)).runner);
    const interrupted = await engine.start(
      { pipeline: { ref: 'implement-review' }, inputs: { task: 'x' } },
      ac.signal,
    );
    expect(interrupted.status).toBe('interrupted');
    expect((await box.runs.readMeta(interrupted.runId)).status).toBe('interrupted');

    const second = reviewAgent(['pass']);
    const resumed = await engineFor(box, second, fakeShell(() => exit(0)).runner).drive(
      interrupted.runId,
      controller().signal,
    );
    expect(resumed.status).toBe('success');
    const retry = second.byNode('implement')[0] as AgentRequest;
    expect(retry.attempt).toBe(2);
    expect(retry.resumeSessionId).toBe('sess-live');
    expect(retry.prompt).toMatch(/^Note: an earlier attempt/);
    const types = (await box.runs.events(interrupted.runId)).map((e) => e.type);
    expect(types).toContain('run.resumed');
    expect(types.at(-1)).toBe('run.finished');
  });

  it('collects the result an orphaned child wrote after the engine died', async () => {
    const agent = reviewAgent(['pass']);
    const engine = engineFor(box, agent, fakeShell(() => exit(0)).runner);
    const meta = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'x' },
    });
    const outputFile = box.runs.nodeFile(meta.runId, 'implement', 1, 'out.jsonl');
    const at = new Date().toISOString();
    await box.runs.append(meta.runId, { seq: 1, at, type: 'run.started', inputs: meta.inputs });
    await box.runs.append(meta.runId, {
      seq: 2,
      at,
      type: 'node.started',
      node: 'implement',
      attempt: 1,
    });
    await box.runs.append(meta.runId, {
      seq: 3,
      at,
      type: 'node.spawned',
      node: 'implement',
      attempt: 1,
      pid: 999_999,
      outputFile,
    });
    agent.collected.set(outputFile, done('finished while nobody watched'));

    let waited = 0;
    const alive = engineFor(box, agent, fakeShell(() => exit(0)).runner, {
      process: { isAlive: () => waited++ < 2, kill: async () => undefined },
    });
    const outcome = await alive.drive(meta.runId, controller().signal);
    expect(outcome.status).toBe('success');
    expect(waited).toBeGreaterThanOrEqual(3);
    expect(agent.byNode('implement')).toHaveLength(0);
    expect(outcome.state.nodes['implement']?.output).toEqual({
      text: 'finished while nobody watched',
    });
  });

  it('cancels a run for good and kills a live child', async () => {
    const engine = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner);
    const meta = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'x' },
    });
    const at = new Date().toISOString();
    await box.runs.append(meta.runId, { seq: 1, at, type: 'run.started', inputs: meta.inputs });
    await box.runs.append(meta.runId, {
      seq: 2,
      at,
      type: 'node.started',
      node: 'implement',
      attempt: 1,
    });
    await box.runs.append(meta.runId, {
      seq: 3,
      at,
      type: 'node.spawned',
      node: 'implement',
      attempt: 1,
      pid: 4242,
      outputFile: path.join(box.root, 'x'),
    });
    const killed: number[] = [];
    const canceller = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner, {
      process: { isAlive: () => true, kill: async (pid) => void killed.push(pid) },
    });
    await canceller.cancel(meta.runId);
    expect(killed).toEqual([4242]);
    expect((await box.runs.readMeta(meta.runId)).status).toBe('cancelled');
    const again = await engine.drive(meta.runId, controller().signal);
    expect(again.status).toBe('cancelled');
  });

  it('tolerates a torn final journal line', async () => {
    const engine = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner);
    const meta = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'x' },
    });
    await fsp.appendFile(
      path.join(box.runs.runDir(meta.runId), 'events.jsonl'),
      '{"seq":1,"type":"run.sta',
    );
    expect(await box.runs.events(meta.runId)).toEqual([]);
    expect((await box.runs.list()).map((m) => m.runId)).toEqual([meta.runId]);
    // Driving after the crash must not merge the next event into the fragment.
    const outcome = await engine.drive(meta.runId, controller().signal);
    expect(outcome.status).toBe('success');
    const reread = await box.runs.events(meta.runId);
    expect(reread[0]?.type).toBe('run.started');
    expect(reread.at(-1)?.type).toBe('run.finished');
  });

  it('keeps a complete final line that only lacks its newline', async () => {
    const engine = engineFor(box, reviewAgent(['pass']), fakeShell(() => exit(0)).runner);
    const meta = await engine.create({
      pipeline: { ref: 'implement-review' },
      inputs: { task: 'x' },
    });
    const file = path.join(box.runs.runDir(meta.runId), 'events.jsonl');
    await fsp.appendFile(
      file,
      JSON.stringify({ seq: 1, at: 'x', type: 'run.started', inputs: meta.inputs }),
    );
    expect(await box.runs.repairTail(meta.runId)).toBe(true);
    expect(await box.runs.repairTail(meta.runId)).toBe(false);
    expect((await box.runs.events(meta.runId)).map((e) => e.type)).toEqual(['run.started']);
  });
});
