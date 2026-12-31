import * as fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LoomEngine } from '../src/engine/runner.js';
import { acquireLease } from '../src/locks/pid-lease.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';
import { done, engineFor, exit, FakeAgent, fakeShell, sandbox } from './helpers.js';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('loom engine and scheduler regressions', () => {
  it('cancels parent and live siblings when a journalled child run is missing (F3107)', async () => {
    const box = sandbox();
    try {
      await box.library.save(
        'pipeline',
        'user',
        'child',
        `loom: 1\nid: child\ninputs:\n  n: { type: integer, required: true }\nnodes:\n  ask: { type: approval, message: "ok?", options: [yes, no] }\nedges:\n  - { from: ask, to: end.success, when: else }\n`,
      );
      await box.library.save(
        'pipeline',
        'user',
        'parent',
        `loom: 1\nid: parent\nnodes:\n  fan:\n    type: map\n    items: "{{ [0, 1] }}"\n    pipeline: child\n    with: { n: "{{ item }}" }\nedges: []\n`,
      );
      const engine = engineFor(box, new FakeAgent(() => done('')), fakeShell(() => exit(0)).runner);
      const parent = await engine.create({ pipeline: { ref: 'parent' }, inputs: {} });
      const liveChild = await engine.create({ pipeline: { ref: 'child' }, inputs: { n: 1 } });
      await box.runs.append(liveChild.runId, {
        seq: 1,
        at: new Date().toISOString(),
        type: 'run.started',
        inputs: { n: 1 },
      });
      const missingId = 'lr_20261205000000_aaaaaa';
      await box.runs.append(parent.runId, {
        seq: 1,
        at: new Date().toISOString(),
        type: 'run.started',
        inputs: {},
      });
      await box.runs.append(parent.runId, {
        seq: 2,
        at: new Date().toISOString(),
        type: 'node.started',
        node: 'fan',
        attempt: 1,
      });
      await box.runs.append(parent.runId, {
        seq: 3,
        at: new Date().toISOString(),
        type: 'node.child',
        node: 'fan',
        attempt: 1,
        index: 0,
        childRunId: missingId,
      });
      await box.runs.append(parent.runId, {
        seq: 4,
        at: new Date().toISOString(),
        type: 'node.child',
        node: 'fan',
        attempt: 1,
        index: 1,
        childRunId: liveChild.runId,
      });

      expect(await engine.cancel(parent.runId)).toBe('cancelled');
      expect((await box.runs.readMeta(parent.runId)).status).toBe('cancelled');
      expect((await box.runs.readMeta(liveChild.runId)).status).toBe('cancelled');
      expect(fs.existsSync(box.runs.runDir(missingId))).toBe(false);
    } finally {
      box.cleanup();
    }
  });

  it('honors abort/cancellation in map node even when a sibling already parked as waiting (F3108)', async () => {
    const box = sandbox();
    try {
      await box.library.save(
        'pipeline',
        'user',
        'child',
        `loom: 1\nid: child\ninputs:\n  n: { type: integer, required: true }\nnodes:\n  route: { type: set, vars: { n: "{{ inputs.n }}" } }\n  ask: { type: approval, message: "Approve?", options: [yes, no] }\n  work: { type: check, run: "echo work" }\nedges:\n  - { from: route, to: ask, when: "inputs.n == 0" }\n  - { from: route, to: work, when: else }\n  - { from: ask, to: end.success, when: else }\n  - { from: work, to: end.success, when: else }\n`,
      );
      await box.library.save(
        'pipeline',
        'user',
        'parent2',
        `loom: 1\nid: parent2\nnodes:\n  fan:\n    type: map\n    items: "{{ [0, 1] }}"\n    concurrency: 2\n    pipeline: child\n    with: { n: "{{ item }}" }\nedges: []\n`,
      );

      const ac = new AbortController();
      const parkedGate = deferred<void>();
      const sh = fakeShell(async () => {
        await parkedGate.promise;
        ac.abort();
        return exit(130);
      }).runner;
      const engine = new LoomEngine({
        library: box.library,
        runs: box.runs,
        projectRoot: box.projectRoot,
        stateRoot: box.stateRoot,
        ownerId: 'test',
        pollMs: 10,
        ports: {
          agent: new FakeAgent(() => done('')),
          shell: sh,
          process: { isAlive: () => false, kill: async () => undefined },
          treeFingerprint: async () => '',
        },
        onEvent: (_runId, ev) => {
          if (ev.type === 'approval.requested') parkedGate.resolve();
        },
      });

      const outcome = await engine.start({ pipeline: { ref: 'parent2' }, inputs: {} }, ac.signal);
      expect(outcome.status).toBe('interrupted');
      expect((await box.runs.readMeta(outcome.runId)).status).toBe('interrupted');
    } finally {
      box.cleanup();
    }
  });

  it('retains waiting runs in scheduler when recheck drive hits transient lease-busy (F3109)', async () => {
    const box = sandbox();
    try {
      let clock = Date.parse('2026-12-12T00:00:00Z');
      await box.library.save(
        'pipeline',
        'user',
        'gated',
        `loom: 1\nid: gated\nnodes:\n  ask:\n    type: approval\n    message: "Ship?"\n    options: [ship, hold]\n    timeoutMs: 60000\n    onTimeout: hold\nedges:\n  - { from: ask, to: end.success, when: else }\n`,
      );
      const engine = engineFor(
        box,
        new FakeAgent(() => done('')),
        fakeShell(() => exit(0)).runner,
        {
          now: () => new Date(clock),
        },
      );
      const first = await engine.start(
        {
          pipeline: { ref: 'gated' },
          inputs: {},
          trigger: { kind: 'cron', key: 'user:gated:t1', detail: 'test' },
        },
        new AbortController().signal,
      );
      const scheduler = new LoomScheduler({
        engine,
        runs: box.runs,
        library: box.library,
        armed: { list: async () => [] } as never,
        stateRoot: box.stateRoot,
        projectRoot: box.projectRoot,
        ownerId: 'test-scheduler',
        now: () => clock,
        onNotice: () => {},
      });
      await (scheduler as unknown as { resumeInterrupted(): Promise<void> }).resumeInterrupted();

      const release = await acquireLease(box.runs.lockFile(first.runId), 'other-holder');
      clock += 35_000;
      await scheduler.tick();
      await scheduler.whenIdle();
      await release();

      clock += 65_000;
      await scheduler.tick();
      await scheduler.whenIdle();
      expect((await box.runs.readMeta(first.runId)).status).toBe('success');
    } finally {
      box.cleanup();
    }
  });

  it('cancels orphan wait promptly when AbortSignal fires during poll sleep (F741)', async () => {
    const box = sandbox();
    try {
      const pipelineText = [
        'loom: 1',
        'id: orphan-wait',
        'entry: work',
        'resume:',
        '  orphan: wait',
        'nodes:',
        '  work:',
        '    type: check',
        '    run: "echo ok"',
      ].join('\n');
      let checks = 0;
      const ac = new AbortController();
      const engine = new LoomEngine({
        library: box.library,
        runs: box.runs,
        projectRoot: box.projectRoot,
        stateRoot: box.stateRoot,
        ownerId: 'test',
        pollMs: 5_000,
        ports: {
          agent: new FakeAgent(() => done('')),
          shell: fakeShell(() => exit(0)).runner,
          process: {
            isAlive: () => {
              checks++;
              if (checks === 2) setTimeout(() => ac.abort(), 15);
              return true;
            },
            kill: async () => undefined,
          },
          treeFingerprint: async () => '',
        },
      });
      const meta = await engine.create({
        pipeline: { text: pipelineText, label: 'orphan-wait.yaml' },
        inputs: {},
      });
      const at = new Date().toISOString();
      await box.runs.append(meta.runId, { type: 'run.started', seq: 1, at, inputs: {} });
      await box.runs.append(meta.runId, {
        type: 'node.started',
        seq: 2,
        at,
        node: 'work',
        attempt: 1,
      });
      await box.runs.append(meta.runId, {
        type: 'node.spawned',
        seq: 3,
        at,
        node: 'work',
        attempt: 1,
        pid: 999_999,
        outputFile: `${box.root}/out.log`,
      });

      const t0 = performance.now();
      const outcome = await engine.drive(meta.runId, ac.signal);
      expect(outcome.status).toBe('interrupted');
      expect(performance.now() - t0).toBeLessThan(1_000);
    } finally {
      box.cleanup();
    }
  });
});
