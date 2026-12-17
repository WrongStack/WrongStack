/**
 * Regression: update() grouped manifest entries by source and reinstalled the
 * repo as `user/repo@ref` without a selector, so after `install('user/repo#first')`
 * every sibling skill in the repo — prompt content the user never chose — was
 * installed and reported as "updated". update() now restricts the reinstall
 * to the skills already installed from that source.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fetcherMocks = vi.hoisted(() => ({ downloadGitHubTarball: vi.fn() }));

vi.mock('../../src/skills/github-fetcher.js', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, downloadGitHubTarball: fetcherMocks.downloadGitHubTarball };
});

import { githubDirectAdapter } from '../../src/skills/registry/github-direct-adapter.js';
import { createSkillsShAdapter } from '../../src/skills/registry/skills-sh-adapter.js';
import { SkillInstaller, type SkillInstallerOptions } from '../../src/skills/skill-installer.js';

let tmpRoot: string;
let projectSkillsDir: string;

beforeEach(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-update-selection-'));
  projectSkillsDir = path.join(tmpRoot, 'project-skills');
  fetcherMocks.downloadGitHubTarball.mockReset();
});

afterEach(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true });
});

/** Every download gets a fresh copy (the installer removes the temp dir). */
async function serveRepo(names: string[], revision = 'original'): Promise<void> {
  fetcherMocks.downloadGitHubTarball.mockImplementation(async () => {
    const dir = await fs.mkdtemp(path.join(tmpRoot, 'repo-'));
    for (const name of names) {
      const skillDir = path.join(dir, 'skills', name);
      await fs.mkdir(skillDir, { recursive: true });
      await fs.writeFile(
        path.join(skillDir, 'SKILL.md'),
        `---\nname: ${name}\ndescription: ${name}-desc\n---\n# ${name} ${revision}`,
      );
    }
    return { tempDir: dir };
  });
}

function makeInstaller(
  registryAdapters?: SkillInstallerOptions['registryAdapters'],
): SkillInstaller {
  return new SkillInstaller({
    registryAdapters,
    manifestPath: path.join(tmpRoot, 'manifest.json'),
    projectSkillsDir,
    globalSkillsDir: path.join(tmpRoot, 'global-skills'),
    projectHash: 'hash-1',
  });
}

const installedNames = async (installer: SkillInstaller) =>
  (await installer.listInstalled()).map((entry) => entry.name).sort();

describe('Registry install and update selection', () => {
  it.each([false, true])(
    'resolves a skills.sh id without search configuration (global: %s)',
    async (global) => {
      await serveRepo(['first', 'second']);
      const installer = makeInstaller();
      const registryId = 'user/repo/first@v2';
      const scope = global ? 'user' : 'project';
      const result = await installer.install('skills.sh:' + registryId, { global });
      expect(result).toMatchObject([
        { name: 'first', source: 'github:user/repo', ref: 'v2', scope },
      ]);
      expect(fetcherMocks.downloadGitHubTarball).toHaveBeenCalledWith(
        expect.objectContaining({ owner: 'user', repo: 'repo', ref: 'v2', skillName: 'first' }),
      );
      const before = await makeInstaller().listInstalled();
      expect(before).toMatchObject([
        { name: 'first', scope, registryFrom: { adapterId: 'skills.sh', registryId } },
      ]);
      await serveRepo(['first', 'second'], 'changed');
      const check = await installer.checkForUpdates('skills.sh:' + registryId, { global });
      expect(check.available).toMatchObject([{ name: 'first', scope, newRef: 'v2' }]);
      expect(await makeInstaller().listInstalled()).toEqual(before);
      const pinned = expect.objectContaining({ owner: 'user', repo: 'repo', ref: 'v2' });
      expect(fetcherMocks.downloadGitHubTarball).toHaveBeenNthCalledWith(2, pinned);
      expect((await installer.update('first', { global })).updated).toEqual([
        { name: 'first', oldRef: 'v2', newRef: 'v2' },
      ]);
      expect(fetcherMocks.downloadGitHubTarball).toHaveBeenNthCalledWith(3, pinned);
      expect(await makeInstaller().listInstalled()).toMatchObject([
        { name: 'first', scope, ref: 'v2', registryFrom: { adapterId: 'skills.sh', registryId } },
      ]);
      const root = global ? path.join(tmpRoot, 'global-skills') : projectSkillsDir;
      expect(await fs.readdir(root)).toEqual(['first']);
      expect(await fs.readFile(path.join(root, 'first', 'SKILL.md'), 'utf8')).toContain(
        'first changed',
      );
    },
  );

  it('keeps registry provenance specific to the installed copy across a shared update', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller([githubDirectAdapter, createSkillsShAdapter()]);
    await installer.install('skills.sh:user/repo/first');
    await installer.install('user/repo#first', { global: true });
    await serveRepo(['first', 'second'], 'updated');
    const update = await makeInstaller().update();
    expect(update.errors).toEqual([]);
    expect(update.updated).toHaveLength(2);
    const entries = await makeInstaller().listInstalled();
    expect(entries).toHaveLength(2);
    expect(entries.find((e) => e.scope === 'project')?.registryFrom).toEqual({
      adapterId: 'skills.sh',
      registryId: 'user/repo/first',
    });
    expect(entries.find((e) => e.scope === 'user')).toMatchObject({ name: 'first' });
    expect(entries.find((e) => e.scope === 'user')?.registryFrom).toBeUndefined();
  });

  it('respects an explicitly GitHub-only installer', async () => {
    const installer = makeInstaller([githubDirectAdapter]);
    await expect(installer.install('skills.sh:user/repo/first')).rejects.toThrow(/invalid/i);
    expect(fetcherMocks.downloadGitHubTarball).not.toHaveBeenCalled();
  });

  it.each(['user//repo/first', 'user/repo/first@', 'user/repo/first#'])(
    'does not silently repair ambiguous registry selectors: %s',
    async (id) => {
      await serveRepo(['first', 'second']);
      const installer = makeInstaller([createSkillsShAdapter()]);
      await expect(installer.install('skills.sh:' + id)).rejects.toThrow(/invalid/i);
      expect(fetcherMocks.downloadGitHubTarball).not.toHaveBeenCalled();
    },
  );

  it('refuses invalid registry choices before downloading or installing siblings', async () => {
    const installer = makeInstaller();
    await expect(installer.install('skills.sh:user/repo/first/extra')).rejects.toThrow(/invalid/i);
    await expect(installer.install('unknown:user/repo')).rejects.toThrow(/invalid|unknown/i);
    expect(fetcherMocks.downloadGitHubTarball).not.toHaveBeenCalled();
    expect(await fs.readdir(tmpRoot)).toEqual([]);
  });
});

describe('GitHub skill folder links', () => {
  const link = 'https://github.com/user/repo/tree/v2/skills/first';

  it('installs only the linked folder at its revision, not the whole repository', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller();
    await installer.install(link + '/');
    expect(fetcherMocks.downloadGitHubTarball).toHaveBeenCalledWith(
      expect.objectContaining({ owner: 'user', repo: 'repo', ref: 'v2' }),
    );
    expect(await fs.readdir(projectSkillsDir)).toEqual(['first']);
    expect(await installer.listInstalled()).toMatchObject([{ name: 'first', ref: 'v2' }]);
  });

  it('limits checks and updates by URL to one installed sibling', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller();
    await installer.install('user/repo');
    await serveRepo(['first', 'second'], 'changed');
    expect((await installer.checkForUpdates(link)).available).toMatchObject([
      { name: 'first', newRef: 'v2' },
    ]);
    expect((await installer.update(link)).updated).toEqual([
      { name: 'first', oldRef: 'main', newRef: 'v2' },
    ]);
    expect(await fs.readFile(path.join(projectSkillsDir, 'second', 'SKILL.md'), 'utf8')).toContain(
      'original',
    );
  });

  it('never substitutes a same-named root skill when the folder disappears', async () => {
    await serveRepo(['first']);
    await makeInstaller().install(link);
    fetcherMocks.downloadGitHubTarball.mockImplementation(async () => {
      const tempDir = await fs.mkdtemp(path.join(tmpRoot, 'root-'));
      await fs.writeFile(
        path.join(tempDir, 'SKILL.md'),
        '---\nname: first\ndescription: root\n---\nother',
      );
      return { tempDir };
    });
    const installer = makeInstaller();
    expect((await installer.checkForUpdates()).errors).toMatchObject([{ name: 'first' }]);
    expect((await installer.update()).errors).toMatchObject([{ name: 'first' }]);
    await expect(installer.install(link)).rejects.toThrow(/skills\/first/);
    expect(await fs.readFile(path.join(projectSkillsDir, 'first', 'SKILL.md'), 'utf8')).toContain(
      'original',
    );
  });

  it('persists an explicit switch to a folder even with unchanged bytes and ref', async () => {
    await serveRepo(['first']);
    const installer = makeInstaller();
    await installer.install('user/repo@v2#first');
    const before = await installer.listInstalled();
    const check = await installer.checkForUpdates(link);
    expect(await installer.listInstalled()).toEqual(before);
    expect(check.available).toMatchObject([{ name: 'first' }]);
    expect((await installer.update(link)).updated).toMatchObject([{ name: 'first' }]);
    expect((await makeInstaller().checkForUpdates(link)).unchanged).toEqual(['first']);
    expect(await makeInstaller().listInstalled()).toMatchObject([
      { name: 'first', folderOnly: true },
    ]);
  });

  it('rejects ambiguous folder links before downloading', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller();
    await expect(installer.install(link + '/assets')).rejects.toThrow(/Invalid skill reference/);
    expect(fetcherMocks.downloadGitHubTarball).not.toHaveBeenCalled();
    expect(await fs.readdir(tmpRoot)).toEqual([]);
  });
});

describe('SkillInstaller.update keeps the selection', () => {
  it.each([undefined, 'user/repo@v2'])(
    'update(%s) does not add unselected siblings',
    async (arg) => {
      await serveRepo(['first', 'second', 'third']);
      const installer = makeInstaller();
      await installer.install('user/repo#first');

      await serveRepo(['first', 'second', 'third'], 'changed');
      const result = await installer.update(arg);

      expect(result.updated.map((entry) => entry.name)).toEqual(['first']);
      expect(await installedNames(installer)).toEqual(['first']);
      expect(await fs.readdir(projectSkillsDir)).toEqual(['first']);
    },
  );

  it('updates every skill of a whole-repo install', async () => {
    await serveRepo(['first', 'second', 'third']);
    const installer = makeInstaller();
    await installer.install('user/repo');

    await serveRepo(['first', 'second', 'third'], 'changed');
    const result = await installer.update();

    expect(result.updated.map((entry) => entry.name).sort()).toEqual(['first', 'second', 'third']);
  });

  it('updates two separate selections from one repo and never the third skill', async () => {
    await serveRepo(['first', 'second', 'third']);
    const installer = makeInstaller();
    await installer.install('user/repo#first');
    await installer.install('user/repo#second');

    await serveRepo(['first', 'second', 'third'], 'changed');
    const result = await installer.update();

    expect(result.updated.map((entry) => entry.name).sort()).toEqual(['first', 'second']);
    expect(await installedNames(installer)).toEqual(['first', 'second']);
  });

  it('records an error instead of installing siblings when the selection vanished upstream', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller();
    await installer.install('user/repo#first');
    await serveRepo(['second', 'third']);

    const result = await installer.update();

    expect(result.updated).toEqual([]);
    expect(result.errors.map((error) => error.name)).toEqual(['first']);
    expect(await installedNames(installer)).toEqual(['first']);
  });

  it('honors an explicit #skillName fragment when updating a multi-skill repo', async () => {
    await serveRepo(['first', 'second']);
    const installer = makeInstaller();
    await installer.install('user/repo');

    const result = await installer.update('user/repo@v2#first');

    expect(result.updated.map((entry) => entry.name)).toEqual(['first']);
  });
});
