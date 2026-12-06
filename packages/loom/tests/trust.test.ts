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
