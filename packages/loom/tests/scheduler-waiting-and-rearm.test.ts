import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArmedStore } from '../src/library/armed.js';
import { acquireLease } from '../src/locks/pid-lease.js';
import type { CronPort } from '../src/ports.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';
import { TriggerStateStore } from '../src/triggers/state.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

const cron: CronPort = {
  validate: () => undefined,
  next: (_expr, _tz, after) => Math.floor(after / 60_000) * 60_000 + 60_000,
};
const signal = () => new AbortController().signal;
const ask = (extra = '') =>
  `loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *"${extra} }
nodes:
  first: { type: approval, message: "Go?", options: [go, stop] }
  second: { type: approval, message: "Sure?", options: [go, stop], timeoutMs: 60000, onTimeout: stop }
edges:
  - { from: first, to: second, when: else }
  - { from: second, to: end.success, when: else }
`;

describe('scheduler: waiting runs and re-armed triggers', () => {
  let box: Sandbox;
  let clock: number;
  beforeEach(() => {
    box = sandbox();
    clock = Date.now();
  });
  afterEach(() => box.cleanup());

  async function setup(text: string) {
    await box.library.save('pipeline', 'project', 'p', text);
    const armed = new ArmedStore(path.join(box.root, 'home', 'armed.json'));
    const arm = async () =>
      armed.arm(box.projectRoot, await box.library.read('pipeline', 'project:p'), 0);
    await arm();
    const shell = fakeShell(() => exit(0));
    const engine = engineFor(box, new FakeAgent(() => done('x')), shell.runner, {
      now: () => new Date(clock),
    });
    const notices: string[] = [];
    const scheduler = new LoomScheduler({
      engine,
      library: box.library,
      runs: box.runs,
      armed,
      projectRoot: box.projectRoot,
      stateRoot: box.stateRoot,
      ownerId: 'test',
      cron,
      now: () => clock,
      onNotice: (m) => notices.push(m),
    });
    const step = async (ms: number) => {
      clock += ms;
      await scheduler.tick();
      await scheduler.whenIdle();
    };
    return { armed, arm, shell, engine, notices, step };
  }

  it('skips a cron fire while the previous run waits for an approval (F3317)', async () => {
    const s = await setup(ask());
    await s.step(60_000);
    expect((await box.runs.list()).map((r) => r.status)).toEqual(['waiting']);
    await s.step(60_000);
    expect(await box.runs.list()).toHaveLength(1);
    expect(s.notices.join('\n')).toMatch(/skipped a cron fire/);
  });

  it('starts another cron run beside a waiting one with overlap: allow', async () => {
    const s = await setup(ask(', overlap: allow'));
    await s.step(60_000);
    await s.step(60_000);
    expect(await box.runs.list()).toHaveLength(2);
  });

  it('still times out a second approval reached while another process drove the run (F3318)', async () => {
    const s = await setup(ask());
    await s.step(60_000);
    const runId = (await box.runs.list())[0]!.runId;
    // Another process answers the first question; the recheck sees it mid-drive.
    await box.runs.updateMeta(runId, { status: 'running' });

    const release = await acquireLease(box.runs.lockFile(runId), 'loom-approve');
    await s.step(31_000);
    await release();
    await box.runs.updateMeta(runId, { status: 'waiting' });
    await s.engine.resolveApproval(runId, 'go', 'someone');
    await s.engine.drive(runId, signal());
    expect((await box.runs.readMeta(runId)).status).toBe('waiting');
    await s.step(61_000);
    await s.step(31_000);
    expect((await box.runs.readMeta(runId)).status).toBe('success');
  });

  it('takes over a run whose approving process died (F3318)', async () => {
    const s = await setup(ask());
    await s.step(60_000);
    const runId = (await box.runs.list())[0]!.runId;
    await s.engine.resolveApproval(runId, 'go', 'someone');
    await s.engine.drive(runId, signal());
    // The process died before it could park the run again: no lease, status still running.
    await box.runs.updateMeta(runId, { status: 'running' });
    await s.step(31_000);
    expect((await box.runs.readMeta(runId)).status).toBe('waiting');
  });

  it('does not fire at once for the time a trigger was disarmed (F3319)', async () => {
    const s = await setup(
      `loom: 1\nid: p\ntriggers:\n  - cron: { expression: "* * * * *" }\nnodes:\n  c: { type: check, run: "echo hi" }\n`,
    );
    clock = Date.now() - 3 * 86_400_000;

    const store = new TriggerStateStore(path.join(box.stateRoot, 'triggers.json'));
    (await store.load()).lastFire['project:p#0'] = clock;
    await store.save();
    await s.armed.disarm(box.projectRoot, 'project:p');
    const entry = await s.arm();
    clock = Date.parse(entry.armedAt);
    await s.step(0);
    expect(s.shell.requests).toHaveLength(0);
    await s.step(60_000);
    expect(s.shell.requests).toHaveLength(1);
  });
});
