import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const SLOW = `loom: 1
id: slow
nodes:
  nap: { type: wait, ms: 20000 }
  after: { type: set, vars: { done: true } }
edges:
  - nap -> after
`;

const engines = () => {
  const make = () => engineFor(box, new FakeAgent(() => done('')), fakeShell(() => exit(0)).runner);
  return { driver: make(), other: make() };
};

async function startSlow() {
  await box.library.save('pipeline', 'user', 'slow', SLOW);
  const { driver, other } = engines();
  const meta = await driver.create({ pipeline: { ref: 'slow' }, inputs: {} });
  const driving = driver.drive(meta.runId, new AbortController().signal);
  // Wait until the driver is inside the wait node.
  for (let i = 0; i < 100; i += 1) {
    const events = await box.runs.events(meta.runId);
    if (events.some((e) => e.type === 'node.started' && e.node === 'nap')) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  return { driver, other, runId: meta.runId, driving };
}

describe('run control from another process', () => {
  it('cancels a run another engine is driving', async () => {
    const { other, runId, driving } = await startSlow();
    expect(await other.cancel(runId)).toBe('requested');
    const outcome = await driving;
    expect(outcome.status).toBe('cancelled');
    expect(outcome.error?.message).toMatch(/Cancelled on request/);
    expect(await box.runs.readControl(runId)).toBeNull();
    expect(await other.cancel(runId)).toBe('not-running');
  }, 15_000);

  it('pauses a driven run so it can be resumed', async () => {
    const { other, runId, driving } = await startSlow();
    expect(await other.requestPause(runId)).toBe(true);
    expect((await driving).status).toBe('interrupted');
    expect(await other.requestPause(runId)).toBe(false);
    expect((await box.runs.readMeta(runId)).status).toBe('interrupted');
  }, 15_000);

  it('applies a cancel asked for while nobody drove the run', async () => {
    await box.library.save('pipeline', 'user', 'slow', SLOW);
    const { driver } = engines();
    const meta = await driver.create({ pipeline: { ref: 'slow' }, inputs: {} });
    await box.runs.requestControl(meta.runId, 'cancel');
    const outcome = await driver.drive(meta.runId, new AbortController().signal);
    expect(outcome.status).toBe('cancelled');
  });
});
