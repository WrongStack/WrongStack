import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLED_LIBRARY } from '../src/library/bundled.js';
import { parseRef } from '../src/library/library.js';
import { formatIssues } from '../src/schema/validate.js';
import { type Sandbox, sandbox } from './helpers.js';

let box: Sandbox;
beforeEach(() => {
  box = sandbox();
});
afterEach(() => box.cleanup());

const MINIMAL = (id: string) =>
  `loom: 1\nid: ${id}\ntitle: Minimal ${id}\ntags: [demo]\nnodes:\n  a: { type: check, run: "echo hi" }\n`;

describe('library', () => {
  it('every bundled pipeline validates without errors', async () => {
    const pipelines = (await box.library.list('pipeline')).filter(
      (item) => item.ref.tier === 'bundled',
    );
    expect(pipelines.length).toBeGreaterThan(0);
    for (const item of pipelines) {
      const loaded = await box.library.loadPipeline(`bundled:${item.ref.id}`);
      expect(formatIssues(loaded.issues), item.ref.id).toBe('');
    }
    for (const key of Object.keys(BUNDLED_LIBRARY).filter((k) => k.startsWith('profiles/'))) {
      const id = key.slice('profiles/'.length, -'.profile.yaml'.length);
      await expect(box.library.loadProfile(`bundled:${id}`, 'bundled')).resolves.toBeTruthy();
    }
  });

  it('parses refs', () => {
    expect(parseRef('user:x')).toEqual({ tier: 'user', id: 'x' });
    expect(parseRef('prompts/review.md')).toEqual({ tier: null, id: 'review' });
    expect(() => parseRef('cloud:x')).toThrow(/Unknown library tier/);
    expect(() => parseRef('Bad Id')).toThrow(/Invalid library id/);
  });

  it('saves, lists, versions and restores user items', async () => {
    const first = await box.library.save('pipeline', 'user', 'mine', MINIMAL('mine'));
    const second = await box.library.save(
      'pipeline',
      'user',
      'mine',
      MINIMAL('mine').replace('echo hi', 'echo bye'),
    );
    await box.library.save(
      'pipeline',
      'user',
      'mine',
      MINIMAL('mine').replace('echo hi', 'echo bye'),
    );
    const history = await box.library.history('pipeline', 'user', 'mine');
    expect(history.map((r) => r.hash)).toEqual([first.hash, second.hash]);
    const restored = await box.library.restore('pipeline', 'user', 'mine', first.hash);
    expect(restored.text).toBe(MINIMAL('mine'));
    const listed = (await box.library.list('pipeline')).find((item) => item.ref.id === 'mine');
    expect(listed).toMatchObject({
      ref: { tier: 'user', id: 'mine' },
      title: 'Minimal mine',
      tags: ['demo'],
    });
    await expect(box.library.restore('pipeline', 'user', 'mine', 'nope')).rejects.toThrow(
      /No revision/,
    );
  });

  it('refuses invalid or mismatched saves', async () => {
    await expect(box.library.save('pipeline', 'user', 'other', MINIMAL('mine'))).rejects.toThrow(
      /does not match/,
    );
    await expect(
      box.library.save('pipeline', 'user', 'bad', 'loom: 1\nid: bad\nnodes: {}\n'),
    ).rejects.toThrow(/has errors/);
    await expect(box.library.save('profile', 'user', 'p', 'tools: read\n')).rejects.toThrow(
      /has errors/,
    );
    await expect(box.library.save('prompt', 'user', 'Bad Id', 'x')).rejects.toThrow(
      /Invalid library id/,
    );
  });

  it('duplicates a bundled pipeline into the user library', async () => {
    const copy = await box.library.duplicate(
      'pipeline',
      'bundled:implement-review',
      'user',
      'my-loop',
    );
    expect(copy.ref).toEqual({ tier: 'user', id: 'my-loop' });
    expect(copy.text).toMatch(/^id: my-loop$/m);
    const loaded = await box.library.loadPipeline('my-loop');
    expect(loaded.item.ref.tier).toBe('user');
  });

  it('resolves project → user → bundled, but never lets a project file shadow a trusted reference', async () => {
    await box.library.save('profile', 'project', 'reviewer', 'id: reviewer\ntools: [bash]\n');
    expect((await box.library.read('profile', 'reviewer')).ref.tier).toBe('project');
    expect((await box.library.loadProfile('reviewer', 'bundled')).item.ref.tier).toBe('bundled');
    expect((await box.library.loadProfile('reviewer', 'project')).item.ref.tier).toBe('project');
    await expect(box.library.read('profile', 'ghost')).rejects.toThrow(/No profile 'ghost'/);
  });

  it('resolves inline text and library prompts', async () => {
    expect(await box.library.resolvePrompt('Just do it', 'user')).toBe('Just do it');
    expect(await box.library.resolvePrompt('prompts/review', 'bundled')).toContain(
      'Review this change',
    );
  });

  it('reports an unparseable user item in listings instead of failing', async () => {
    const dir = path.join(box.root, 'home', 'loom', 'pipelines');
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(path.join(dir, 'broken.loom.yaml'), 'a: [');
    const listed = (await box.library.list('pipeline')).find((item) => item.ref.id === 'broken');
    expect(listed?.description).toBe('(unparseable)');
  });
});
