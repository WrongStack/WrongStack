import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SkillManifestStore } from '../../src/skills/manifest-store.js';
import { SkillInstaller } from '../../src/skills/skill-installer.js';

const log = vi.fn<(message: string) => void>();
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  return { ...real, rm: vi.fn(real.rm) };
});
const download = vi.hoisted(() => vi.fn());
vi.mock('../../src/skills/github-fetcher.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  downloadGitHubTarball: download,
}));
let root: string;
let installer: SkillInstaller;
let upstream: number;
const manifest = () => path.join(root, 'manifest.json');
const dest = (...parts: string[]) => path.join(root, 'project', 'first', ...parts);
const record = () => fs.readFile(manifest(), 'utf8');
async function populate(dir: string) {
  await fs.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    '---\nname: first\ndescription: example\n---\noriginal',
  );
  await fs.writeFile(path.join(dir, 'assets', 'icon'), Buffer.from([255, 0, upstream]));
}
async function snapshot() {
  const names = (await fs.readdir(dest(), { recursive: true })).sort();
  return Promise.all(
    names.map(async (file) => [
      file,
      (await fs.stat(dest(file))).isFile() ? await fs.readFile(dest(file)) : null,
    ]),
  );
}
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-safety-'));
  log.mockClear();
  upstream = 1;
  download.mockReset().mockImplementation(async () => {
    const tempDir = await fs.mkdtemp(path.join(root, 'repo-'));
    await populate(tempDir);
    return { tempDir };
  });
  installer = new SkillInstaller({
    log,
    manifestPath: manifest(),
    projectSkillsDir: path.join(root, 'project'),
    globalSkillsDir: path.join(root, 'profile'),
    projectHash: 'here',
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(fs.rm).mockReset();
  await fs.rm(root, { recursive: true, force: true });
});

it('previews packages without creating destinations, links, or a manifest', async () => {
  const local = path.join(root, 'local');
  await populate(path.join(local, 'first'));
  expect(await installer.previewInstall('user/repo')).toMatchObject([
    { name: 'first', scope: 'project' },
  ]);
  expect(await installer.previewImport(local, { global: true, link: true })).toMatchObject([
    { name: 'first', scope: 'user' },
  ]);
  expect(await fs.readdir(root)).toEqual(['local']);
  await installer.install('user/repo');
  await fs.writeFile(dest('notes.txt'), 'local notes');
  const before = await record();
  const original = await snapshot();
  await expect(installer.previewInstall('user/repo')).rejects.toThrow(/local/i);
  expect(await snapshot()).toEqual(original);
  expect(await record()).toBe(before);
});

it('skips cyclic directory links in both import preview and apply', async () => {
  const local = path.join(root, 'local');
  await populate(path.join(local, 'first'));
  const loop = path.join(local, 'loop');
  await fs.symlink(loop, loop, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    const preview = await installer.previewImport(local);
    expect(preview.map((skill) => skill.name)).toEqual(['first']);
    expect(await fs.readdir(root)).toEqual(['local']);
    expect(await installer.importFromDir(local)).toEqual(preview);
  } finally {
    await fs.unlink(loop);
  }
});

it('separates unchecked local imports from verified copies of the same name', async () => {
  const local = path.join(root, 'local');
  await populate(path.join(local, 'first'));
  await installer.importFromDir(local);
  await installer.install('user/repo', { global: true });
  const before = await record();
  const original = await snapshot();
  upstream = 2;
  await populate(path.join(local, 'first'));
  await installer.previewImport(local);
  expect(await snapshot()).toEqual(original);
  upstream = 1;
  for (const result of [await installer.checkForUpdates(), await installer.update()]) {
    expect(result.unchanged).toEqual(['first']);
    expect(result.unchecked).toEqual([{ name: 'first', scope: 'project' }]);
    expect(result.errors).toEqual([]);
  }
  expect(await record()).toBe(before);
});

function failManifestWrite() {
  vi.spyOn(SkillManifestStore.prototype, 'write').mockRejectedValueOnce(
    new Error('manifest write failed'),
  );
}

it('leaves no installed files after a failed first manifest write', async () => {
  failManifestWrite();
  await expect(installer.install('user/repo')).rejects.toThrow('manifest write failed');
  expect(await fs.readdir(path.dirname(dest()))).toEqual([]);
  expect(await installer.listInstalled()).toEqual([]);
  await installer.install('user/repo');
  expect(await installer.listInstalled()).toHaveLength(1);
});

it('restores the original bytes and record when an update cannot be recorded', async () => {
  await installer.install('user/repo');
  const original = await snapshot();
  const before = await record();
  upstream = 2;
  failManifestWrite();
  const result = await installer.update('first');
  expect(result.updated).toEqual([]);
  expect(result.errors).toEqual([{ name: 'first', error: 'manifest write failed' }]);
  expect(await snapshot()).toEqual(original);
  expect(await record()).toBe(before);
  expect(await fs.readdir(path.dirname(dest()))).toEqual(['first']);
  expect((await installer.update('first')).updated).toHaveLength(1);
});

it('restores the entire skill when uninstall cannot persist the manifest, then allows retry', async () => {
  await installer.install('user/repo');
  await fs.writeFile(dest('notes.txt'), 'local notes');
  const original = await snapshot();
  const before = await record();
  failManifestWrite();
  await expect(installer.uninstall('first')).rejects.toThrow('manifest write failed');
  expect(await record()).toBe(before);
  expect(await fs.readdir(path.dirname(dest()))).toEqual(['first']);
  expect(await snapshot()).toEqual(original);
  await installer.uninstall('first');
  expect(await installer.listInstalled()).toEqual([]);
  expect(await fs.readdir(path.dirname(dest()))).toEqual([]);
});

it('does not discard the directory if the scoped manifest entry disappeared before commit', async () => {
  await installer.install('user/repo');
  const original = await snapshot();
  vi.spyOn(SkillManifestStore.prototype, 'removeEntry').mockResolvedValueOnce(false);
  await expect(installer.uninstall('first')).rejects.toThrow(/changed/i);
  expect(await snapshot()).toEqual(original);
});

it('reports residual files without rejecting an already committed uninstall', async () => {
  await installer.install('user/repo');
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  vi.mocked(fs.rm).mockImplementation(async (file, options) => {
    if (path.basename(String(file)).startsWith('.skill-remove-')) throw new Error('locked backup');
    return real.rm(file, options);
  });
  await installer.uninstall('first');
  expect(await installer.listInstalled()).toEqual([]);
  await expect(fs.stat(dest())).rejects.toMatchObject({ code: 'ENOENT' });
  const [backup] = await fs.readdir(path.dirname(dest()));
  if (!backup) throw new Error('Expected a retained backup');
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining(path.join(path.dirname(dest()), backup)),
  );
  expect(log).toHaveBeenCalledWith(expect.stringMatching(/uninstalled.*locked backup/i));
});

it('removes a stale record without affecting the other scope', async () => {
  await installer.install('user/repo');
  await installer.install('user/repo', { global: true });
  await fs.rename(dest(), path.join(root, 'moved'));
  await installer.uninstall('first');
  expect(await installer.listInstalled()).toEqual([
    expect.objectContaining({ name: 'first', scope: 'user' }),
  ]);
  expect(await fs.readFile(path.join(root, 'profile', 'first', 'assets', 'icon'))).toEqual(
    Buffer.from([255, 0, 1]),
  );
});

it('keeps the original recoverable if another writer blocks rollback', async () => {
  await installer.install('user/repo');
  const before = await record();
  vi.spyOn(SkillManifestStore.prototype, 'write').mockImplementationOnce(async () => {
    await fs.mkdir(dest());
    await fs.writeFile(dest('mine'), 'new owner');
    throw new Error('manifest write failed');
  });
  await expect(installer.uninstall('first')).rejects.toThrow(/Recover the original files/);
  expect(await record()).toBe(before);
  expect(await fs.readFile(dest('mine'), 'utf8')).toBe('new owner');
  const backup = (await fs.readdir(path.dirname(dest()))).find((n) =>
    n.startsWith('.skill-remove-'),
  );
  if (!backup) throw new Error('Expected the original directory to survive');
  expect(await fs.readFile(path.join(path.dirname(dest()), backup, 'assets', 'icon'))).toEqual(
    Buffer.from([255, 0, 1]),
  );
});

it('checks resource bytes on the same ref without installing or rewriting the manifest', async () => {
  await installer.install('user/repo');
  const before = await record(),
    original = await snapshot();
  const stamp = await fs.stat(dest());
  expect(await installer.checkForUpdates()).toEqual({
    available: [],
    unchanged: ['first'],
    errors: [],
  });
  upstream = 2;
  expect(await installer.checkForUpdates('first', { global: false })).toEqual({
    available: [{ name: 'first', scope: 'project', oldRef: 'main', newRef: 'main' }],
    unchanged: [],
    errors: [],
  });
  expect(await record()).toBe(before);
  expect(await snapshot()).toEqual(original);
  expect((await fs.stat(dest())).ino).toBe(stamp.ino);
  expect((await fs.readdir(root)).filter((n) => n.startsWith('repo-'))).toEqual([]);
  expect((await installer.update()).updated).toHaveLength(1);
  expect(await fs.readFile(dest('assets', 'icon'))).toEqual(Buffer.from([255, 0, 2]));
  expect((await installer.checkForUpdates()).unchanged).toEqual(['first']);
});

it.each(['edited', 'added', 'deleted', 'ignored', 'binary', 'empty-directory'])(
  'protects %s local content on check, update and reinstall',
  async (kind) => {
    await installer.install('user/repo');
    if (kind === 'deleted') await fs.unlink(dest('SKILL.md'));
    if (kind === 'edited') await fs.writeFile(dest('SKILL.md'), 'my notes');
    if (kind === 'added') await fs.writeFile(dest('notes.txt'), 'mine');
    if (kind === 'ignored') {
      await fs.mkdir(dest('dist'));
      await fs.writeFile(dest('dist', 'keep'), 'mine');
    }
    if (kind === 'binary') await fs.writeFile(dest('assets', 'icon'), Buffer.from([255, 0, 3]));
    if (kind === 'empty-directory') await fs.mkdir(dest('mine'));
    const before = await snapshot(),
      original = await record();
    upstream = 2;
    expect((await installer.update()).errors).toEqual([
      { name: 'first', error: expect.stringMatching(/local/i) },
    ]);
    await expect(installer.install('user/repo')).rejects.toThrow(/local/i);
    expect((await installer.checkForUpdates()).errors).toHaveLength(1);
    expect(await snapshot()).toEqual(before);
    expect(await record()).toBe(original);
  },
);

it('refuses unmanaged destinations even when importing as a link', async () => {
  await fs.mkdir(dest(), { recursive: true });
  await fs.writeFile(dest('SKILL.md'), 'authored');
  const foreign = path.join(root, 'foreign');
  await populate(path.join(foreign, 'first'));
  await expect(installer.install('user/repo')).rejects.toThrow(/unmanaged/i);
  for (const link of [false, true])
    await expect(installer.importFromDir(foreign, { link })).rejects.toThrow(/unmanaged/i);
  expect(await fs.readFile(dest('SKILL.md'), 'utf8')).toBe('authored');
  await expect(record()).rejects.toMatchObject({ code: 'ENOENT' });
});

it('does not replace a modified local import or adopt it from another source', async () => {
  const foreign = path.join(root, 'foreign');
  await populate(path.join(foreign, 'first'));
  await installer.importFromDir(foreign);
  await expect(installer.install('user/repo')).rejects.toThrow(/source/i);
  await fs.writeFile(dest('SKILL.md'), 'custom');
  await expect(installer.importFromDir(foreign)).rejects.toThrow(/local/i);
  expect(await fs.readFile(dest('SKILL.md'), 'utf8')).toBe('custom');
});

it('rechecks the destination when a local edit follows a successful preview', async () => {
  await installer.install('user/repo');
  upstream = 2;
  expect((await installer.checkForUpdates('first')).available).toHaveLength(1);
  await fs.writeFile(dest('SKILL.md'), 'edited after preview');
  const before = await snapshot();
  const original = await record();
  const result = await installer.update('first');
  expect(result.updated).toEqual([]);
  expect(result.errors).toEqual([{ name: 'first', error: expect.stringMatching(/local changes/) }]);
  expect(await snapshot()).toEqual(before);
  expect(await record()).toBe(original);
});

it('fails closed on legacy records and isolates scopes', async () => {
  await installer.install('user/repo');
  const legacy = JSON.parse(await record());
  delete legacy.skills[0].contentHash;
  await fs.writeFile(manifest(), JSON.stringify(legacy));
  await installer.install('user/repo', { global: true });
  upstream = 2;
  const original = await snapshot();
  const check = await installer.checkForUpdates();
  expect(check.available.map((e) => e.scope)).toEqual(['user']);
  expect(check.errors).toHaveLength(1);
  expect((await installer.update('first', { global: false })).errors).toHaveLength(1);
  expect(await snapshot()).toEqual(original);
});
