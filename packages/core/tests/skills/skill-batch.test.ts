import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DefaultSkillLoader } from '../../src/execution/skill-loader.js';
import { SkillManifestStore } from '../../src/skills/manifest-store.js';
import { SkillInstaller } from '../../src/skills/skill-installer.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return { ...real, rename: vi.fn(real.rename) };
});
const download = vi.hoisted(() => vi.fn());
vi.mock('../../src/skills/github-fetcher.js', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  downloadGitHubTarball: download,
}));

let root: string;
let source: string;
let project: string;
let manifest: string;
let installer: SkillInstaller;
let loader: DefaultSkillLoader;
const read = (file: string) => fs.readFile(file, 'utf8');
async function seed(folder: string, name: string, body: string) {
  const dir = path.join(source, folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    '---\nname: ' + name + '\ndescription: example\n---\n' + body,
  );
}
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-batch-'));
  source = path.join(root, 'source');
  project = path.join(root, 'project');
  manifest = path.join(root, 'manifest.json');
  const paths = resolveWstackPaths({ projectRoot: root, userHome: path.join(root, 'home') });
  loader = new DefaultSkillLoader({ paths, readClaudeSkills: false, foreignSources: false });
  vi.spyOn(loader, 'invalidateCache');
  installer = new SkillInstaller({
    manifestPath: manifest,
    projectSkillsDir: project,
    globalSkillsDir: path.join(root, 'profile'),
    projectHash: 'here',
    skillLoader: loader,
  });
  download.mockReset().mockImplementation(async () => {
    const tempDir = await fs.mkdtemp(path.join(root, 'repo-'));
    await fs.cp(source, path.join(tempDir, 'skills'), { recursive: true });
    return { tempDir };
  });
  await seed('a', 'alpha', 'new');
  await seed('b', 'beta', 'new');
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.mocked(fs.rename).mockReset();
  await fs.rm(root, { recursive: true, force: true });
});

it.each(['install', 'copy', 'link'])(
  'leaves no partial %s after a sibling conflicts',
  async (mode) => {
    const conflict = path.join(project, 'beta');
    await fs.mkdir(conflict, { recursive: true });
    await fs.writeFile(path.join(conflict, 'notes'), 'authored');
    const action = () =>
      mode === 'install'
        ? installer.install('user/repo')
        : installer.importFromDir(source, { link: mode === 'link' });
    await expect(action()).rejects.toThrow(/unmanaged/);
    expect(await fs.readdir(project)).toEqual(['beta']);
    expect(await read(path.join(conflict, 'notes'))).toBe('authored');
    await expect(read(manifest)).rejects.toMatchObject({ code: 'ENOENT' });
    expect(loader.invalidateCache).not.toHaveBeenCalled();
    await fs.rename(conflict, path.join(root, 'authored'));
    expect((await action()).map((s) => s.name).sort()).toEqual(['alpha', 'beta']);
    expect(loader.invalidateCache).toHaveBeenCalledTimes(1);
  },
);

it('restores a replacement and removes new siblings when a later publish fails', async () => {
  await seed('a', 'alpha', 'old');
  await installer.install('user/repo#alpha');
  const previous = await read(manifest);
  await seed('a', 'alpha', 'new');
  await seed('c', 'gamma', 'new');
  const real = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  vi.mocked(fs.rename).mockImplementation(async (from, to) => {
    if (to === path.join(project, 'gamma')) throw new Error('injected rename failure');
    await real.rename(from, to);
  });
  await expect(installer.install('user/repo')).rejects.toThrow('injected rename failure');
  expect(await read(manifest)).toBe(previous);
  expect(await fs.readdir(project)).toEqual(['alpha']);
  expect(await read(path.join(project, 'alpha', 'SKILL.md'))).toContain('old');
  vi.mocked(fs.rename).mockReset();
  expect(await installer.install('user/repo')).toHaveLength(3);
});

it('publishes the whole batch in one manifest write and rolls back if that write fails', async () => {
  await installer.install('user/repo#alpha', { global: true });
  const previous = await read(manifest);
  const write = vi
    .spyOn(SkillManifestStore.prototype, 'write')
    .mockRejectedValueOnce(new Error('manifest unavailable'));
  await expect(installer.install('user/repo')).rejects.toThrow('manifest unavailable');
  expect(write.mock.calls[0]?.[0].skills.map((s) => s.scope + ':' + s.name).sort()).toEqual([
    'project:alpha',
    'project:beta',
    'user:alpha',
  ]);
  expect(await read(manifest)).toBe(previous);
  expect(await fs.readdir(project)).toEqual([]);
  write.mockClear();
  await installer.install('user/repo');
  expect(write).toHaveBeenCalledTimes(1);
  expect(await installer.listInstalled()).toHaveLength(3);
});

it.each([false, true])(
  'rolls back imported siblings and preserves both sources on manifest failure (link=%s)',
  async (link) => {
    vi.spyOn(SkillManifestStore.prototype, 'write').mockRejectedValueOnce(
      new Error('cannot save imports'),
    );
    await expect(installer.importFromDir(source, { link })).rejects.toThrow('cannot save imports');
    expect(await fs.readdir(project)).toEqual([]);
    expect(await installer.listInstalled()).toEqual([]);
    expect(await read(path.join(source, 'a', 'SKILL.md'))).toContain('name: alpha');
    expect(await read(path.join(source, 'b', 'SKILL.md'))).toContain('name: beta');
    expect(await installer.importFromDir(source, { link })).toHaveLength(2);
  },
);

it('rejects duplicate names before publishing a batch', async () => {
  await seed('b', 'alpha', 'other');
  await expect(installer.importFromDir(source)).rejects.toThrow(/duplicate.*alpha/i);
  expect(await installer.listInstalled()).toEqual([]);
  await expect(fs.stat(path.join(project, 'alpha'))).rejects.toMatchObject({ code: 'ENOENT' });
});
