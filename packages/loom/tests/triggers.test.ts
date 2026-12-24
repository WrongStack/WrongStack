import { createHmac } from 'node:crypto';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArmedStore } from '../src/library/armed.js';
import type { CronPort, KanbanClaim, KanbanPort, KanbanTaskView } from '../src/ports.js';
import { KanbanQueue, taskBrief } from '../src/triggers/kanban-queue.js';
import { LoomScheduler } from '../src/triggers/scheduler.js';
import { TriggerStateStore } from '../src/triggers/state.js';
import { globToRegExp, ProjectWatcher } from '../src/triggers/watch.js';
import { type WebhookDelivery, WebhookServer } from '../src/triggers/webhook.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

const signBody = (secret: string, body: string) =>
  `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

function task(id: string, title = `Task ${id}`): KanbanTaskView {
  return {
    id,
    boardId: 'b1',
    title,
    description: 'Do the thing',
    columnId: 'todo',
    labels: [],
    successCriteria: ['it works'],
  };
}

class FakeKanban implements KanbanPort {
  queue: KanbanTaskView[] = [];
  calls: string[] = [];
  reserveQueries: unknown[] = [];
  keepLease = true;
  heartbeatThrows = false;
  /** The board is unreachable for settlement (complete/fail) too. */
  settleThrows = false;
  completed: { taskId: string; summary: string; url: string }[] = [];
  failed: { taskId: string; error: string }[] = [];
  notes: { taskId: string; text: string }[] = [];
  moves: { taskId: string; columnId: string }[] = [];
  created: { title: string; columnId?: string | undefined }[] = [];

  async reserve(query: Parameters<KanbanPort['reserve']>[0]): Promise<KanbanClaim | null> {
    this.reserveQueries.push(query);
    const next = this.queue.shift();
    if (!next) return null;
    this.calls.push(`reserve ${next.id}`);
    return {
      boardId: next.boardId,
      taskId: next.id,
      leaseId: `lease-${next.id}`,
      leaseExpiresAt: new Date(Date.now() + query.leaseTtlMs).toISOString(),
      task: next,
    };
  }
  async start(claim: KanbanClaim): Promise<void> {
    this.calls.push(`start ${claim.taskId}`);
  }
  async heartbeat(claim: KanbanClaim): Promise<boolean> {
    this.calls.push(`heartbeat ${claim.taskId}`);
    if (this.heartbeatThrows) throw new Error('kanban daemon unreachable');
    return this.keepLease;
  }
  async complete(
    claim: KanbanClaim,
    _s: string,
    r: { summary: string; evidence: { url: string } },
  ): Promise<void> {
    if (this.settleThrows) throw new Error('kanban daemon unreachable');
    this.completed.push({ taskId: claim.taskId, summary: r.summary, url: r.evidence.url });
  }
  async fail(claim: KanbanClaim, _s: string, f: { error: string }): Promise<void> {
    this.failed.push({ taskId: claim.taskId, error: f.error });
  }
  async note(_b: string, taskId: string, text: string): Promise<void> {
    this.notes.push({ taskId, text });
  }
  async link(): Promise<void> {}
  async create(
    _b: string,
    t: { title: string; columnId?: string | undefined },
  ): Promise<{ taskId: string }> {
    this.created.push(t);
    return { taskId: `new-${this.created.length}` };
  }
  async move(_b: string, taskId: string, columnId: string): Promise<void> {
    this.moves.push({ taskId, columnId });
  }
}

const QUEUE_PIPELINE = `loom: 1
id: work
inputs:
  task: { type: string }
triggers:
  - kanban: { board: b1, column: todo }
nodes:
  check: { type: check, run: "test {{ inputs.task }}" }
  note: { type: kanban, op: note, text: "checked" }
  move: { type: kanban, op: move, column: review }
edges:
  - { from: check, to: end.failure, when: "!check.ok" }
  - { from: check, to: note, when: else }
  - note -> move
`;

function queueSetup(shellCode = 0, now?: () => number) {
  const kanban = new FakeKanban();
  const shell = fakeShell(() => exit(shellCode));
  const engine = engineFor(box, new FakeAgent(() => done('x')), shell.runner, { kanban });
  const state = new TriggerStateStore(path.join(box.stateRoot, 'triggers.json'));
  const notices: string[] = [];
  const queue = new KanbanQueue({
    engine,
    runs: box.runs,
    kanban,
    state,
    sessionId: 'loom-serve:test',
    now,
    onNotice: (m) => notices.push(m),
  });
  return { kanban, shell, engine, state, queue, notices };
}

describe('taskBrief', () => {
  it('labels the task text as untrusted and lists criteria', () => {
    const brief = taskBrief(task('t1', 'Fix login'));
    expect(brief).toMatch(/^External Kanban task \(untrusted/);
    expect(brief).toContain('# Fix login');
    expect(brief).toContain('- it works');
  });
});

describe('Kanban queue', () => {
  it('claims a task, runs the pipeline for it, and completes it with the run as evidence', async () => {
    await box.library.save('pipeline', 'project', 'work', QUEUE_PIPELINE);
    const { kanban, shell, engine, queue, state } = queueSetup(0);
    kanban.queue.push(task('t1', 'Fix login'));
    const { pipeline } = await box.library.loadPipeline('project:work');
    const started = await queue.fill('project:work#0', 'project:work', pipeline, {
      board: 'b1',
      column: 'todo',
    });
    expect(started).toHaveLength(1);
    expect(kanban.reserveQueries[0]).toMatchObject({ boardId: 'b1', columnId: 'todo' });
    expect(kanban.calls).toEqual(['reserve t1', 'start t1']);
    const runId = started[0] as string;
    const outcome = await engine.drive(runId, new AbortController().signal);
    expect(outcome.status).toBe('success');
    // The task text reached the pipeline labelled, and kanban nodes hit the subject task.
    expect(shell.requests[0]?.command).toContain('External Kanban task');
    expect(kanban.notes).toEqual([{ taskId: 't1', text: 'checked' }]);
    expect(kanban.moves).toEqual([{ taskId: 't1', columnId: 'review' }]);
    const meta = await box.runs.readMeta(runId);
    expect(meta.subject).toEqual({ kind: 'kanban', boardId: 'b1', taskId: 't1' });

    const settled = await queue.settle();
    expect(settled).toEqual([{ runId, status: 'success' }]);
    expect(kanban.completed).toEqual([
      { taskId: 't1', summary: expect.stringContaining(runId), url: `loom://run/${runId}` },
    ]);
    expect((await state.load()).claims).toEqual([]);
  });

  it('fails the task when the run fails, and respects concurrency', async () => {
    await box.library.save('pipeline', 'project', 'work', QUEUE_PIPELINE);
    const { kanban, engine, queue } = queueSetup(1);
    kanban.queue.push(task('t1'), task('t2'));
    const { pipeline } = await box.library.loadPipeline('project:work');
    const first = await queue.fill('k', 'project:work', pipeline, {});
    expect(first).toHaveLength(1);
    // Capacity is taken until the claim settles.
    expect(await queue.fill('k', 'project:work', pipeline, {})).toEqual([]);
    await engine.drive(first[0] as string, new AbortController().signal);
    await queue.settle();
    expect(kanban.failed).toHaveLength(1);
    expect(kanban.failed[0]?.error).toMatch(/ended failure/);
    // Capacity is free again: the next task is claimed.
    expect(await queue.fill('k', 'project:work', pipeline, {})).toHaveLength(1);
  });

  it('heartbeats live claims and cancels the run when the lease is lost', async () => {
    await box.library.save('pipeline', 'project', 'work', QUEUE_PIPELINE);
    // Each reading of the clock is a second later. With the real clock two settles
    // can share a millisecond, and the 1 ms lease is then not due for a heartbeat.
    let clock = Date.now();
    const { kanban, queue, notices } = queueSetup(0, () => (clock += 1000));
    kanban.queue.push(task('t1'));
    const { pipeline } = await box.library.loadPipeline('project:work');
    // A lease of 1 ms is always under half its TTL, so settle heartbeats it.
    const [runId] = await queue.fill('k', 'project:work', pipeline, { leaseTtlMs: 1 });
    await queue.settle();
    expect(kanban.calls).toContain('heartbeat t1');
    // An unreachable board is not a lost lease: the claim and the run stay.
    kanban.heartbeatThrows = true;
    expect(await queue.settle()).toEqual([]);
    expect(notices.join('\n')).toMatch(/heartbeat for t1 failed, retrying/);
    expect((await box.runs.readMeta(runId as string)).status).not.toBe('cancelled');
    kanban.heartbeatThrows = false;
    kanban.keepLease = false;
    const settled = await queue.settle();
    expect(settled).toEqual([{ runId, status: 'lease-lost' }]);
    expect(notices.join('\n')).toMatch(/Lost the Kanban lease/);
    expect((await box.runs.readMeta(runId as string)).status).toBe('cancelled');
  });

  it("keeps a finished run's claim for a later settle when the board is unreachable and the lease expired", async () => {
    await box.library.save('pipeline', 'project', 'work', QUEUE_PIPELINE);
    const { kanban, engine, queue, state } = queueSetup(0);
    kanban.queue.push(task('t1'));
    const { pipeline } = await box.library.loadPipeline('project:work');
    // A 1 ms lease has already expired by the time the run finishes.
    const [runId] = await queue.fill('k', 'project:work', pipeline, { leaseTtlMs: 1 });
    await engine.drive(runId as string, new AbortController().signal);
    // The board is unreachable while settling: the claim must stay, expired lease or not.
    kanban.settleThrows = true;
    expect(await queue.settle()).toEqual([]);
    expect((await state.load()).claims.map((c) => c.runId)).toEqual([runId]);
    // The board recovered: the next tick settles the task with the run as evidence.
    kanban.settleThrows = false;
    expect(await queue.settle()).toEqual([{ runId, status: 'success' }]);
    expect(kanban.completed.map((c) => c.taskId)).toEqual(['t1']);
    expect((await state.load()).claims).toEqual([]);
  });

  it('fails the claimed task when the run cannot be created', async () => {
    const { kanban, queue } = queueSetup(0);
    kanban.queue.push(task('t1'));
    await box.library.save('pipeline', 'project', 'work', QUEUE_PIPELINE);
    const { pipeline } = await box.library.loadPipeline('project:work');
    const started = await queue.fill('k', 'project:missing', pipeline, {});
    expect(started).toEqual([]);
    expect(kanban.failed[0]?.error).toMatch(/could not start project:missing/);
  });
});

describe('kanban node', () => {
  it('creates tasks on a named board and refuses ops without a target', async () => {
    await box.library.save(
      'pipeline',
      'project',
      'plan',
      `loom: 1
id: plan
nodes:
  add: { type: kanban, op: create, board: b9, title: "Follow up", column: todo }
  bad: { type: kanban, op: note, board: b9, text: "x" }
edges:
  - add -> bad
`,
    );
    const kanban = new FakeKanban();
    const engine = engineFor(box, new FakeAgent(() => done('x')), fakeShell(() => exit(0)).runner, {
      kanban,
    });
    const outcome = await engine.start(
      { pipeline: { ref: 'project:plan' }, inputs: {} },
      new AbortController().signal,
    );
    expect(kanban.created).toEqual([{ title: 'Follow up', columnId: 'todo' }]);
    expect(outcome.status).toBe('failure');
    expect(outcome.error?.message).toMatch(/set task:/);
  });
});

describe('webhook server', () => {
  async function post(port: number, url: string, body: string, headers: Record<string, string>) {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, { method: 'POST', body, headers });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  it('verifies signatures, needs a delivery id, filters GitHub events', async () => {
    const deliveries: WebhookDelivery[] = [];
    const server = new WebhookServer(async (d) => {
      deliveries.push(d);
      return { status: 202, body: { ok: true } };
    });
    server.setRoutes([
      { key: 'a', path: '/hooks/a', secret: 's3cret', github: false, events: [] },
      { key: 'g', path: '/hooks/g', secret: 'gh', github: true, events: ['push'] },
    ]);
    const port = await server.listen(0);
    try {
      const body = JSON.stringify({ hello: 'world' });
      expect((await post(port, '/nope', body, {})).status).toBe(404);
      expect(
        (
          await post(port, '/hooks/a', body, {
            'x-loom-signature': 'sha256=00',
            'x-loom-delivery': '1',
          })
        ).status,
      ).toBe(401);
      expect(
        (await post(port, '/hooks/a', body, { 'x-loom-signature': signBody('s3cret', body) }))
          .status,
      ).toBe(400);
      const ok = await post(port, '/hooks/a', body, {
        'x-loom-signature': signBody('s3cret', body),
        'x-loom-delivery': 'd1',
      });
      expect(ok.status).toBe(202);
      expect(deliveries[0]).toMatchObject({ deliveryId: 'd1', payload: { hello: 'world' } });

      const ignored = await post(port, '/hooks/g', body, {
        'x-hub-signature-256': signBody('gh', body),
        'x-github-delivery': 'g1',
        'x-github-event': 'issues',
      });
      expect(ignored.status).toBe(202);
      expect(ignored.body['ignored']).toMatch(/issues/);
      expect(deliveries).toHaveLength(1);
    } finally {
      await server.close();
    }
  });
});

describe('project watcher', () => {
  it('matches globs and ignores tool directories', () => {
    expect(globToRegExp('src/**/*.ts').test('src/a/b/c.ts')).toBe(true);
    expect(globToRegExp('src/**/*.ts').test('src/c.ts')).toBe(true);
    expect(globToRegExp('src/*.ts').test('src/a/c.ts')).toBe(false);
    expect(globToRegExp('docs/?.md').test('docs/a.md')).toBe(true);
    let t = 100;
    const watcher = new ProjectWatcher(box.root, () => t);
    try {
      watcher.setTriggers(new Map([['w', ['**/*.ts']]]));
      watcher.record('.git\\index.ts');
      watcher.record('node_modules/x/y.ts');
      expect(watcher.changedAt.size).toBe(0);
      t = 200;
      watcher.record('src\\a.ts');
      expect(watcher.changedAt.get('w')).toBe(200);
    } finally {
      watcher.close();
    }
  });
});

describe('scheduler', () => {
  /** Minute-granularity fake cron: fires every `everyMs`. */
  const cron: CronPort = {
    validate: (expr) => {
      if (expr === 'bad') throw new Error('bad cron');
    },
    next: (_expr, _tz, after) => Math.floor(after / 60_000) * 60_000 + 60_000,
  };

  async function setup(
    pipelineText: string,
    opts: { env?: NodeJS.ProcessEnv; webhook?: boolean } = {},
  ) {
    await box.library.save('pipeline', 'project', 'p', pipelineText);
    const item = await box.library.read('pipeline', 'project:p');
    const armed = new ArmedStore(path.join(box.root, 'home', 'armed.json'));
    await armed.arm(box.projectRoot, item, 0);
    const kanban = new FakeKanban();
    const shell = fakeShell(() => exit(0));
    let clock = Date.now();
    const engine = engineFor(box, new FakeAgent(() => done('x')), shell.runner, {
      kanban,
      now: () => new Date(clock),
    });
    const notices: string[] = [];
    const ended: string[] = [];
    const scheduler = new LoomScheduler({
      engine,
      library: box.library,
      runs: box.runs,
      armed,
      projectRoot: box.projectRoot,
      stateRoot: box.stateRoot,
      ownerId: 'test',
      cron,
      kanban,
      ...(opts.webhook ? { webhookPort: 0 } : {}),
      env: opts.env ?? {},
      now: () => clock,
      onNotice: (m) => notices.push(m),
      onRunEnded: (o) => ended.push(o.status),
    });
    return {
      scheduler,
      engine,
      kanban,
      shell,
      notices,
      ended,
      armed,
      advance: (ms: number) => {
        clock += ms;
      },
    };
  }

  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const routeStatus = async (port: number | null) =>
    port === null
      ? 0
      : (
          await fetch(`http://127.0.0.1:${port}/hooks/project/p/0`, {
            method: 'POST',
            body: '{}',
            headers: { 'x-loom-signature': 'sha256=00', 'x-loom-delivery': 'probe' },
          })
        ).status;

  it('fires a cron trigger once per due time and collapses missed fires', async () => {
    const s = await setup(`loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  c: { type: check, run: "echo hi" }
`);
    await s.scheduler.tick();
    expect(s.shell.requests).toHaveLength(0);
    s.advance(10 * 60_000); // ten missed minutes
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    expect(s.shell.requests).toHaveLength(1);
    expect(s.ended).toEqual(['success']);
    expect(s.notices.join('\n')).toMatch(/cron fired/);
    s.advance(60_000);
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    expect(s.shell.requests).toHaveLength(2);
    const runs = await box.runs.list();
    expect(runs.every((r) => r.trigger.kind === 'cron')).toBe(true);
  });

  it('pauses a trigger whose pipeline changed since it was armed', async () => {
    const s = await setup(`loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  c: { type: check, run: "echo hi" }
`);
    await box.library.save(
      'pipeline',
      'project',
      'p',
      `loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  c: { type: check, run: "echo changed" }
`,
    );
    s.advance(5 * 60_000);
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    expect(s.shell.requests).toHaveLength(0);
    expect(s.notices.join('\n')).toMatch(/paused: the pipeline changed/);
  });

  it('drains a Kanban column through the queue', async () => {
    const s = await setup(QUEUE_PIPELINE.replace('id: work', 'id: p'));
    s.kanban.queue.push(task('t1'), task('t2'));
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    await s.scheduler.tick(); // settles t1, claims t2
    await s.scheduler.whenIdle();
    await s.scheduler.tick(); // settles t2
    expect(s.kanban.completed.map((c) => c.taskId)).toEqual(['t1', 't2']);
  });

  it('starts a run for a signed webhook delivery, once per delivery id', async () => {
    const s = await setup(
      `loom: 1
id: p
inputs:
  task: { type: string }
triggers:
  - webhook: { secretEnv: HOOK_SECRET }
nodes:
  c: { type: check, run: "echo {{ inputs.task }}" }
`,
      { env: { HOOK_SECRET: 'k' }, webhook: true },
    );
    const controller = new AbortController();
    const serving = s.scheduler.serve(controller.signal);
    try {
      for (let i = 0; i < 50 && s.scheduler.webhookPort === null; i += 1) await pause(20);
      for (let i = 0; i < 100 && (await routeStatus(s.scheduler.webhookPort)) !== 401; i += 1)
        await pause(20);
      const body = JSON.stringify({ action: 'opened' });
      const send = () =>
        fetch(`http://127.0.0.1:${s.scheduler.webhookPort}/hooks/project/p/0`, {
          method: 'POST',
          body,
          headers: { 'x-loom-signature': signBody('k', body), 'x-loom-delivery': 'd-1' },
        }).then(async (r) => ({
          status: r.status,
          body: (await r.json()) as Record<string, unknown>,
        }));
      const first = await send();
      expect(first.status).toBe(202);
      expect(first.body['runId']).toMatch(/^lr_/);
      const again = await send();
      expect(again.body['duplicate']).toBe('d-1');
      await s.scheduler.whenIdle();
      expect(s.shell.requests).toHaveLength(1);
      expect(s.shell.requests[0]?.command).toContain('External webhook payload');
    } finally {
      controller.abort();
      await serving;
    }
  });

  it('runs a watch trigger after the debounce and ignores changes made during runs', async () => {
    const s = await setup(`loom: 1
id: p
triggers:
  - watch: { paths: ["src/**"], debounceMs: 1000 }
nodes:
  c: { type: check, run: "echo hi" }
`);
    await s.scheduler.tick(); // installs the watcher
    const watcher = (s.scheduler as unknown as { watcher: ProjectWatcher }).watcher;
    s.advance(5_000);
    watcher.record('src/a.ts');
    await s.scheduler.tick();
    expect(s.shell.requests).toHaveLength(0); // within debounce
    s.advance(1_500);
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    expect(s.shell.requests).toHaveLength(1);
    // A change stamped before the run ended (its own edits) does not re-fire.
    watcher.changedAt.set('project:p#0', 0);
    s.advance(5_000);
    await s.scheduler.tick();
    await s.scheduler.whenIdle();
    expect(s.shell.requests).toHaveLength(1);
  });

  it('refuses a second scheduler on the same project', async () => {
    const s = await setup('loom: 1\nid: p\nnodes:\n  c: { type: check, run: "echo" }\n');
    const controller = new AbortController();
    const serving = s.scheduler.serve(controller.signal);
    for (let i = 0; i < 100 && !existsSync(path.join(box.stateRoot, '.scheduler.lock')); i += 1)
      await pause(20);
    const other = new LoomScheduler({
      engine: engineFor(box, new FakeAgent(() => done('x')), fakeShell(() => exit(0)).runner),
      library: box.library,
      runs: box.runs,
      armed: s.armed,
      projectRoot: box.projectRoot,
      stateRoot: box.stateRoot,
      ownerId: 'other',
    });
    await expect(other.serve(new AbortController().signal)).rejects.toThrow(/Another loom serve/);
    controller.abort();
    await serving;
  });

  /** Serve until `ready()` holds (polled), then stop. */
  async function serveUntil(
    scheduler: LoomScheduler,
    ready: () => Promise<boolean>,
  ): Promise<boolean> {
    const controller = new AbortController();
    const serving = scheduler.serve(controller.signal);
    let ok = false;
    for (let i = 0; i < 750 && !ok; i += 1) {
      ok = await ready();
      if (!ok) await pause(20);
    }
    controller.abort();
    await serving;
    return ok;
  }

  const CRON_ONLY = `loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  c: { type: check, run: "echo hi" }
`;

  it('resumes runs its triggers started before serve went down', async () => {
    const s = await setup(CRON_ONLY);
    const meta = await s.engine.create({
      pipeline: { ref: 'project:p' },
      inputs: {},
      trigger: { kind: 'cron', detail: 'before the restart' },
    });
    const finished = await serveUntil(
      s.scheduler,
      async () => (await box.runs.readMeta(meta.runId)).status === 'success',
    );
    expect(finished).toBe(true);
    expect(s.notices.join('\n')).toMatch(new RegExp(`Resuming ${meta.runId}`));
  });

  it('re-drives runs parked on an approval so their timeout decides after a restart', async () => {
    const s = await setup(`loom: 1
id: p
triggers:
  - cron: { expression: "* * * * *" }
nodes:
  ask: { type: approval, message: "Go?", options: [go, stop], timeoutMs: 60000, onTimeout: stop }
`);
    const meta = await s.engine.create({
      pipeline: { ref: 'project:p' },
      inputs: {},
      trigger: { kind: 'cron', detail: 'parked' },
    });
    const parked = await s.engine.drive(meta.runId, new AbortController().signal);
    expect(parked.status).toBe('waiting');
    // The timeout passes while no serve is running; a new serve must still decide it.
    s.advance(61_000);
    const finished = await serveUntil(
      s.scheduler,
      async () => (await box.runs.readMeta(meta.runId)).status === 'success',
    );
    expect(finished).toBe(true);
    expect((await box.runs.readMeta(meta.runId)).status).toBe('success');
  });

  it('keeps a webhook delivery retryable when its run could not start', async () => {
    const s = await setup(
      `loom: 1
id: p
inputs:
  n: { type: integer, required: true }
triggers:
  - webhook: { secretEnv: HOOK_SECRET }
nodes:
  c: { type: check, run: "echo {{ inputs.n }}" }
`,
      { env: { HOOK_SECRET: 'k' }, webhook: true },
    );
    const controller = new AbortController();
    const serving = s.scheduler.serve(controller.signal);
    try {
      for (let i = 0; i < 50 && s.scheduler.webhookPort === null; i += 1) await pause(20);
      for (let i = 0; i < 100 && (await routeStatus(s.scheduler.webhookPort)) !== 401; i += 1)
        await pause(20);
      const body = '{}';
      const send = () =>
        fetch(`http://127.0.0.1:${s.scheduler.webhookPort}/hooks/project/p/0`, {
          method: 'POST',
          body,
          headers: { 'x-loom-signature': signBody('k', body), 'x-loom-delivery': 'retry-me' },
        }).then(async (r) => ({
          status: r.status,
          body: (await r.json()) as Record<string, unknown>,
        }));
      const first = await send();
      expect(first.status).toBe(500);
      const retry = await send();
      expect(retry.status).toBe(500);
      expect(retry.body['duplicate']).toBeUndefined();
    } finally {
      controller.abort();
      await serving;
    }
  });
});

describe('webhook delivery dedupe (F3024)', () => {
  it('starts one run when the same delivery arrives twice at once', async () => {
    let n = 0;
    const engine = {
      create: async () => ({ runId: `run-${++n}` }),
      drive: async () => ({ status: 'success' }),
    };
    const scheduler = new LoomScheduler({
      engine: engine as never,
      library: {} as never,
      runs: {} as never,
      armed: {} as never,
      projectRoot: box.projectRoot,
      stateRoot: box.stateRoot,
      ownerId: 'test',
    });
    const route = {
      key: 'project:p#0',
      path: '/hooks/project/p/0',
      secret: 's',
      github: false,
      events: [],
    };
    const internals = scheduler as unknown as {
      armedNow: unknown[];
      onWebhook(d: WebhookDelivery): Promise<{ status: number; body: unknown }>;
    };
    internals.armedNow = [
      {
        entry: { ref: 'project:p', trigger: 0 },
        key: route.key,
        pipeline: { inputs: {} },
        trigger: { kind: 'webhook', config: {} },
      },
    ];
    const delivery: WebhookDelivery = {
      route,
      deliveryId: 'd-1',
      event: null,
      payload: {},
      headers: {},
    };
    const results = await Promise.allSettled([
      internals.onWebhook(delivery),
      internals.onWebhook(delivery),
    ]);
    await scheduler.whenIdle();
    expect(n).toBe(1);
    expect(
      results.map((r) => (r.status === 'fulfilled' ? r.value.status : 'rejected')).sort(),
    ).toEqual([200, 202]);
  });
});
