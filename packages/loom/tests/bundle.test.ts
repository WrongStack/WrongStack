import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LoomError } from '../src/errors.js';
import { applyImport, exportBundle, planImport, readBundle } from '../src/library/bundle.js';
import { LoomLibrary } from '../src/library/library.js';
import { reviewPipeline } from '../src/library/trust.js';
import { type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const PIPE = `loom: 1
id: ship
nodes:
  build:
    type: agent
    profile: "user:builder"
    prompt: "user:prompts/build-it"
  child: { type: pipeline, ref: "user:helper" }
edges:
  - build -> child -> end.success
`;
const HELPER = `loom: 1
id: helper
nodes:
  check: { type: check, run: "echo hi" }
edges:
  - check -> end.success
`;
const BUILDER = 'id: builder\nsystem: user:prompts/builder-system\ntools: [read]\n';

async function seed() {
  await box.library.save('prompt', 'user', 'build-it', 'Build it.\n');
  await box.library.save('prompt', 'user', 'builder-system', 'You build.\n');
  await box.library.save('profile', 'user', 'builder', BUILDER);
  await box.library.save('pipeline', 'user', 'helper', HELPER);
  await box.library.save('pipeline', 'user', 'ship', PIPE);
}

describe('bundles', () => {
  it('exports a pipeline with every user item it uses, and nothing bundled', async () => {
    await seed();
    const bundle = await exportBundle(box.library, 'ship');
    expect(bundle.root).toBe('ship');
    expect(bundle.items.map((i) => `${i.kind}:${i.id}`).sort()).toEqual([
      'pipeline:helper',
      'pipeline:ship',
      'profile:builder',
      'prompt:build-it',
      'prompt:builder-system',
    ]);
    await expect(exportBundle(box.library, 'bundled:implement-review')).rejects.toThrow(/bundled/);
  });

  it('imports into the project tier, pointing references at it', async () => {
    await seed();
    const bundle = readBundle(JSON.stringify(await exportBundle(box.library, 'ship')));
    const plan = await planImport(box.library, bundle, 'project');
    expect(plan.every((i) => i.current === undefined && !i.same)).toBe(true);
    const ship = plan.find((i) => i.id === 'ship');
    expect(ship?.text).toContain('profile: "project:builder"');
    expect(ship?.text).toContain('ref: "project:helper"');

    const written = await applyImport(box.library, bundle, 'project');
    expect(written.map((i) => i.kind)).toEqual([
      'prompt',
      'prompt',
      'profile',
      'pipeline',
      'pipeline',
    ]);
    const review = await reviewPipeline(
      box.library,
      await box.library.read('pipeline', 'project:ship'),
    );
    expect(review.items).toHaveLength(5);
    expect(review.hash).toMatch(/^[0-9a-f]{16}$/);

    // A second import changes nothing.
    const again = await planImport(box.library, bundle, 'project');
    expect(again.every((i) => i.same)).toBe(true);
    expect(await applyImport(box.library, bundle, 'project')).toEqual([]);
  });

  it('refuses a bundle edited after export, or one that is not a bundle', async () => {
    await seed();
    const bundle = await exportBundle(box.library, 'ship');
    const tampered = {
      ...bundle,
      items: bundle.items.map((i) => (i.kind === 'prompt' ? { ...i, text: 'rm -rf' } : i)),
    };
    expect(() => readBundle(JSON.stringify(tampered))).toThrow(/changed after it was exported/);
    expect(() => readBundle('{"loom":1}')).toThrow(LoomError);
    expect(() => readBundle('nope')).toThrow(LoomError);
  });
});

describe('remove', () => {
  it('deletes an item, keeps its revisions, and refuses a stale hash', async () => {
    await seed();
    const item = await box.library.read('pipeline', 'user:helper');
    await expect(box.library.remove('pipeline', 'user', 'helper', 'stale')).rejects.toThrow(
      /changed since/,
    );
    await box.library.remove('pipeline', 'user', 'helper', item.hash);
    await expect(box.library.read('pipeline', 'user:helper')).rejects.toThrow(/No pipeline/);
    const history = await box.library.history('pipeline', 'user', 'helper');
    expect(history.at(-1)?.hash).toBe(item.hash);
    await box.library.restore('pipeline', 'user', 'helper', item.hash);
    expect((await box.library.read('pipeline', 'user:helper')).text).toBe(HELPER);
  });

  it('cannot delete bundled items', async () => {
    const lib = new LoomLibrary({
      userRoot: path.join(box.root, 'u'),
      projectRoot: null,
      revisionsRoot: { user: path.join(box.root, 'r'), project: null },
    });
    await expect(lib.remove('pipeline', 'user', 'implement-review')).rejects.toThrow(/No pipeline/);
  });
});
