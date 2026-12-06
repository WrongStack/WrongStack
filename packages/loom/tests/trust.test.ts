import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ArmedStore } from '../src/library/armed.js';
import { reviewPipeline, TrustStore } from '../src/library/trust.js';
import { done, engineFor, exit, FakeAgent, fakeShell, type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
let trust: TrustStore;
beforeEach(() => {
  box = sandbox();
  trust = new TrustStore(path.join(box.root, 'home', 'trust.json'), box.projectRoot);
  box.library.setRunGuard(trust.guard());
});
afterEach(() => box.cleanup());

const signal = () => new AbortController().signal;

const PROJECT_PIPELINE = `loom: 1
id: team
inputs:
  who: { type: profile, default: "project:team-reviewer" }
triggers:
  - cron: { expression: "0 9 * * 1-5" }
nodes:
  build: { type: check, run: "bun run build" }
  review: { type: agent, profile: "{{ inputs.who }}", prompt: prompts/team-review }
  child: { type: pipeline, ref: helper }
edges:
  - build -> review -> child
`;

async function seedProject() {
  await box.library.save('pipeline', 'project', 'team', PROJECT_PIPELINE);
  await box.library.save(
    'profile',
    'project',
    'team-reviewer',
    'id: team-reviewer\ntools: [read, bash]\nallowSubagents: true\n',
  );
  await box.library.save('prompt', 'project', 'team-review', 'Review it.');
  await box.library.save(
    'pipeline',
    'project',
    'helper',
    'loom: 1\nid: helper\nnodes:\n  h: { type: check, run: "echo helper" }\n',
  );
}

describe('project trust', () => {
  it('reviews the project closure and what it can do', async () => {
    await seedProject();
    const item = await box.library.read('pipeline', 'project:team');
    const review = await reviewPipeline(box.library, item);
    expect(review.items.map((i) => `${i.kind}:${i.ref.id}`).sort()).toEqual([
      'pipeline:helper',
      'pipeline:team',
      'profile:team-reviewer',
      'prompt:team-review',
    ]);
    const text = review.capabilities.join('\n');
    expect(text).toContain('team.build: runs shell command: bun run build');
    expect(text).toContain(
      'agent profile project:team-reviewer with tools read, bash, may spawn subagents',
    );
    expect(text).toContain('declares a cron trigger (fires only once armed)');
    expect(text).toContain('helper.h: runs shell command: echo helper');
    expect(review.dynamic).toEqual(['team.review.profile = {{ inputs.who }}']);
  });

  it('refuses unapproved project items at run time and allows them once approved', async () => {
    await seedProject();
    const engine = engineFor(box, new FakeAgent(() => done('ok')), fakeShell(() => exit(0)).runner);
    await expect(engine.start({ pipeline: { ref: 'team' }, inputs: {} }, signal())).rejects.toThrow(
      /pipeline project:team .* not approved/,
    );

    // Approving only the pipeline is not enough: the profile it picks at run time is checked too.
    await trust.approve([await box.library.read('pipeline', 'project:team')]);
    const partial = await engine.start({ pipeline: { ref: 'team' }, inputs: {} }, signal());
    expect(partial.status).toBe('failure');
    expect(partial.error?.message).toMatch(/profile project:team-reviewer .* not approved/);

    const review = await reviewPipeline(
      box.library,
      await box.library.read('pipeline', 'project:team'),
    );
    await trust.approve(review.items);
    const ok = await engine.start({ pipeline: { ref: 'team' }, inputs: {} }, signal());
    expect(ok.status).toBe('success');

    // Any edit needs a new approval.
    await box.library.save('prompt', 'project', 'team-review', 'Review it carefully.');
    const edited = await engine.start({ pipeline: { ref: 'team' }, inputs: {} }, signal());
    expect(edited.error?.message).toMatch(
      /prompt project:team-review .* not approved \(or changed since\)/,
    );
  });

  it('never gates bundled or user items, and lists and revokes approvals', async () => {
    const engine = engineFor(
      box,
      new FakeAgent((r) =>
        done('', r.node === 'review' ? { verdict: 'pass', issues: [] } : undefined),
      ),
      fakeShell(() => exit(0)).runner,
    );
    expect(
      (
        await engine.start(
          { pipeline: { ref: 'implement-review' }, inputs: { task: 'x' } },
          signal(),
        )
      ).status,
    ).toBe('success');
    await seedProject();
    expect(
      await trust.isTrusted(await box.library.read('pipeline', 'bundled:implement-review')),
    ).toBe(true);
    await trust.approve([await box.library.read('pipeline', 'project:helper')]);
    expect((await trust.list()).map((e) => `${e.kind}:${e.id}`)).toEqual(['pipeline:helper']);
    expect(await trust.revoke('pipeline', 'helper')).toBe(true);
    expect(await trust.revoke('pipeline', 'helper')).toBe(false);
  });
});

describe('armed triggers', () => {
  it('arms, lists, pins to content and disarms', async () => {
    await box.library.save(
      'pipeline',
      'user',
      'nightly',
      'loom: 1\nid: nightly\ntriggers:\n  - cron: { expression: "0 2 * * *" }\nnodes:\n  a: { type: check, run: x }\n',
    );
    const store = new ArmedStore(path.join(box.root, 'home', 'armed.json'));
    const item = await box.library.read('pipeline', 'nightly');
    await store.arm(box.projectRoot, item, 0);
    await store.arm(box.projectRoot, item, 0);
    const list = await store.list(box.projectRoot);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ ref: 'user:nightly', trigger: 0, hash: item.hash });
    expect(await store.list(path.join(box.root, 'elsewhere'))).toEqual([]);
    expect(await store.disarm(box.projectRoot, 'user:nightly')).toBe(1);
    expect(await store.list(box.projectRoot)).toEqual([]);
  });
});

describe('concurrent read-modify-write stores (F3033, F3034, F3035)', () => {
  // Gate at the fs seam: a rename waits until every read and temp write requested so
  // far has landed, so unserialized writers overlap; serialized ones never wait.
  async function gated<T>(work: () => Promise<T>): Promise<T> {
    const { promises: fsp } = await import('node:fs');
    const real = { readFile: fsp.readFile, writeFile: fsp.writeFile, rename: fsp.rename };
    const pending: Promise<unknown>[] = [];
    const track =
      <F extends (...args: never[]) => Promise<unknown>>(fn: F) =>
      (...args: Parameters<F>) => {
        const p = fn(...args);
        pending.push(p.catch(() => undefined));
        return p;
      };
    fsp.readFile = track(real.readFile) as typeof fsp.readFile;
    fsp.writeFile = track(real.writeFile) as typeof fsp.writeFile;
    fsp.rename = (async (...args: Parameters<typeof real.rename>) => {
      await Promise.all([...pending]);
      return real.rename(...args);
    }) as typeof fsp.rename;
    try {
      return await work();
    } finally {
      Object.assign(fsp, real);
    }
  }
  const item = (id: string) =>
    ({ ref: { tier: 'project', id }, hash: `h-${id}`, kind: 'pipeline' }) as never;

  it('keeps both of two concurrent arms', async () => {
    const armed = new ArmedStore(path.join(box.root, 'armed.json'));
    await gated(() =>
      Promise.all([
        armed.arm(box.projectRoot, item('a'), 0),
        armed.arm(box.projectRoot, item('b'), 0),
      ]),
    );
    expect((await armed.list(box.projectRoot)).map((e) => e.ref).sort()).toEqual([
      'project:a',
      'project:b',
    ]);
  });

  it('keeps both of two concurrent approvals in the shared trust file', async () => {
    const file = path.join(box.root, 'trust.json');
    const a = new TrustStore(file, path.join(box.root, 'projA'));
    const b = new TrustStore(file, path.join(box.root, 'projB'));
    await gated(() => Promise.all([a.approve([item('p1')]), b.approve([item('p2')])]));
    expect(await a.isTrusted(item('p1'))).toBe(true);
    expect(await b.isTrusted(item('p2'))).toBe(true);
  });

  it('overlapping trigger-state saves all succeed and the latest content lands', async () => {
    const { TriggerStateStore } = await import('../src/triggers/state.js');
    const { promises: fsp } = await import('node:fs');
    const file = path.join(box.root, 'triggers.json');
    for (let round = 0; round < 10; round += 1) {
      const store = new TriggerStateStore(file);
      await store.load();
      await store.save();
      const id = `d-${round}`;
      await gated(() => Promise.all([store.save(), store.recordDelivery('k', id)]));
      const disk = JSON.parse(await fsp.readFile(file, 'utf8'));
      expect(disk.deliveries.k).toContain(id);
    }
  });
});
