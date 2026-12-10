import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const signal = () => new AbortController().signal;
const shell = () => fakeShell((req) => exit(0, req.command)).runner;

const GATED = `loom: 1
id: gated
nodes:
  ask:
    type: approval
    message: "Ship?"
    options: [ship, hold]
  shipped: { type: set, vars: { result: shipped } }
  held: { type: set, vars: { result: held } }
edges:
  - { from: ask, to: shipped, when: "ask.output.choice == 'ship'" }
  - { from: ask, to: held, when: else }
output:
  result: "{{ vars.result }}"
`;

async function startGated(): Promise<{ runId: string; seq: number }> {
  await box.library.save('pipeline', 'user', 'gated', GATED);
  const engine = engineFor(box, new FakeAgent(() => done('')), shell());
  const first = await engine.start({ pipeline: { ref: 'gated' }, inputs: {} }, signal());
  expect(first.status).toBe('waiting');
  const events = await box.runs.events(first.runId);
  const seq = events.findLast((event) => event.type === 'approval.requested')?.seq;
  expect(typeof seq).toBe('number');
  return { runId: first.runId, seq: seq as number };
}

describe('stale approval fence (approvalSeq)', () => {
  it('refuses an answer whose seq does not match the parked request and leaves it waiting', async () => {
    const { runId, seq } = await startGated();
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    await expect(
      engine.resolveApproval(runId, 'ship', 'chat', { approvalSeq: seq + 100 }),
    ).rejects.toThrow(/stale/);
    // The refused answer must not have decided anything.
    expect((await box.runs.readMeta(runId)).status).toBe('waiting');
    const events = await box.runs.events(runId);
    expect(events.some((event) => event.type === 'approval.resolved')).toBe(false);
  });

  it('accepts the answer whose seq matches the parked request', async () => {
    const { runId, seq } = await startGated();
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const root = await engine.resolveApproval(runId, 'ship', 'chat', { approvalSeq: seq });
    expect(root).toBe(runId);
    const final = await engine.drive(root, signal());
    expect(final.status).toBe('success');
    expect(final.state.output).toEqual({ result: 'shipped' });
  });

  it('still approves without a fence, so existing callers are unchanged', async () => {
    const { runId } = await startGated();
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const root = await engine.resolveApproval(runId, 'hold', 'cli');
    expect(root).toBe(runId);
    const final = await engine.drive(root, signal());
    expect(final.status).toBe('success');
    expect(final.state.output).toEqual({ result: 'held' });
  });

  it('rejects a non-current seq even after the run moved on past a decision', async () => {
    const { runId, seq } = await startGated();
    const engine = engineFor(box, new FakeAgent(() => done('')), shell());
    const root = await engine.resolveApproval(runId, 'ship', 'chat', { approvalSeq: seq });
    await engine.drive(root, signal());
    // The run is finished now: any seq answers nothing.
    await expect(
      engine.resolveApproval(runId, 'ship', 'chat', { approvalSeq: seq }),
    ).rejects.toThrow(/not waiting/);
  });
});
