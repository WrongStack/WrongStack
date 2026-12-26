import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArmedStore } from '../src/library/armed.js';
import { acquireLease } from '../src/locks/pid-lease.js';
import type { CronPort } from '../src/ports.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

const cron: CronPort = {
  validate: () => undefined,
  next: (_expr, _tz, after) => Math.floor(after / 60_000) * 60_000 + 60_000,
};

const PIPELINE = `loom: 1
id: cron-pipe
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  first: { type: approval, message: "Go?", options: [go, stop] }
  second: { type: approval, message: "Sure?", options: [go, stop], timeoutMs: 60000, onTimeout: stop }
edges:
  - { from: first, to: second, when: else }
  - { from: second, to: end.success, when: else }
`;

describe('Loom scheduler Round 2 audit regression (F3429)', () => {
  let box: Sandbox;
  beforeEach(() => {
    box = sandbox();
  });
  afterEach(() => box.cleanup());

  it('tracks externally-leased running runs on restart to prevent overlapping cron fires (F3429)', async () => {
    await box.library.save('pipeline', 'project', 'cron-pipe', PIPELINE);
    const armed = new ArmedStore(path.join(box.root, 'home', 'armed.json'));
    await armed.arm(box.projectRoot, await box.library.read('pipeline', 'project:cron-pipe'), 0);

    let clock = Date.UTC(2026, 11, 26, 1, 0, 0);
    const engine = engineFor(box, new FakeAgent(() => done('')), fakeShell(() => exit(0)).runner, {
      now: () => new Date(clock),
    });

    const meta = await engine.create({
      pipeline: { ref: 'project:cron-pipe' },
      inputs: {},
      trigger: { kind: 'cron', key: 'project:cron-pipe#0' },
    });
    await box.runs.updateMeta(meta.runId, { status: 'running' });

    const release = await acquireLease(box.runs.lockFile(meta.runId), 'external-driver');
    const sched = new LoomScheduler({
      engine,
      runs: box.runs,
      library: box.library,
      armed,
      projectRoot: box.projectRoot,
      stateRoot: box.stateRoot,
      ownerId: 'sched-restart',
      cron,
      now: () => clock,
      onNotice: () => {},
    });
    try {
      await (sched as unknown as { resumeInterrupted(): Promise<void> }).resumeInterrupted();
      await sched.whenIdle();

      clock += 61_000;
      await sched.tick();
      await sched.whenIdle();
      expect(await box.runs.list()).toHaveLength(1);
    } finally {
      await release();
    }

    clock += 61_000;
    await sched.tick();
    await sched.whenIdle();
    expect((await box.runs.readMeta(meta.runId)).status).toBe('waiting');
  });
});
