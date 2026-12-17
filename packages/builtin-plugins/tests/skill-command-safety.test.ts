import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Context } from '@wrongstack/core/agent';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { buildSkillGeneratorCommand } from '../src/skills-plugin-authoring.js';
import {
  buildSkillImportCommand,
  buildSkillInstallCommand,
  buildSkillUninstallCommand,
  buildSkillUpdateCommand,
} from '../src/skills-plugin-registry.js';

const download = vi.hoisted(() => vi.fn());
vi.mock('../../core/src/skills/github-fetcher.js', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  downloadGitHubTarball: download,
}));
let root: string;
let ctx: Context;
let source: string;
let body: string;
const install = buildSkillInstallCommand();
const update = buildSkillUpdateCommand();
const remove = buildSkillUninstallCommand();
const local = buildSkillImportCommand();
const gen = buildSkillGeneratorCommand();

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'skill-command-'));
  vi.stubEnv('WRONGSTACK_HOME', path.join(root, 'home'));
  ctx = { projectRoot: root } as Context;
  source = path.join(root, 'local skills');
  body = '---\nname: review\ndescription: Review changes\n---\nv1';
  await fs.mkdir(path.join(source, 'review'), { recursive: true });
  await fs.writeFile(path.join(source, 'review', 'SKILL.md'), body);
  download.mockReset().mockImplementation(async () => {
    const tempDir = await fs.mkdtemp(path.join(root, 'download-'));
    await fs.writeFile(path.join(tempDir, 'SKILL.md'), body);
    return { tempDir };
  });
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fs.rm(root, { recursive: true, force: true });
});

async function snapshot() {
  const files = (await fs.readdir(root, { recursive: true })).sort();
  return Promise.all(
    files.map(async (file) => {
      const full = path.join(root, file);
      return [file, (await fs.lstat(full)).isFile() ? await fs.readFile(full) : null];
    }),
  );
}

it.each([
  [install, 'org/repo --glboal'],
  [install, 'org/repo other'],
  [update, '--chek'],
  [update, 'review other'],
  [update, '""'],
  [update, '-n'],
  [remove, 'review --glboal'],
  [remove, 'review extra'],
  [local, '"local skills" --lnk'],
  [local, '"local skills" extra'],
  [local, '--from=cursor --from-claude'],
  [local, '--from claude "local skills"'],
  [gen, 'skeleton review extra'],
  [gen, 'skeleton review --dry-rnu'],
  [gen, 'skeleton review --desc --check'],
  [gen, 'skeleton review --dry-run'],
  [gen, 'from-prompt "# Review" --dry-run'],
  [gen, 'from-prompt # Review --check'],
  [gen, 'from-prompt "# Review" extra'],
  [update, 'review --global=false'],
  [update, '--dry-run --typo'],
  [remove, '--unknown review'],
  [install, 'org/repo --check=false'],
  [gen, 'from-prompt "# Review" --chek'],
  [gen, 'edit review --typo'],
] as const)('rejects invalid $0.name arguments: %s %s', async (command, args) => {
  const before = await snapshot();
  const result = await command.run(args, ctx);
  expect(await snapshot()).toEqual(before);
  expect(download).not.toHaveBeenCalled();
  expect(result?.message).toMatch(/usage|unknown|unexpected|invalid/i);
});

it.each(['--check', '--dry-run'])('keeps every preview read-only with %s', async (flag) => {
  const before = await snapshot();
  expect((await install.run(`org/repo ${flag}`, ctx))?.message).toMatch(/would install.*review/is);
  expect((await local.run(`${flag} "local skills" --link`, ctx))?.message).toMatch(
    /would import.*review/is,
  );
  expect(await snapshot()).toEqual(before);
  expect((await install.run('org/repo --global', ctx))?.message).toContain('Installed 1');
  expect((await local.run('"local skills"', ctx))?.message).toContain('Imported 1');
  body += '\nchanged';
  const installed = await snapshot();
  for (const args of ['', flag]) {
    const result = await update.run(args, ctx);
    expect(result?.message).toMatch(/not checked.*review/i);
    expect(result?.message).not.toMatch(/up to date/i);
  }
  expect((await update.run(`--global ${flag}`, ctx))?.message).toMatch(/available.*review/is);
  expect((await remove.run(`review ${flag}`, ctx))?.message).toMatch(
    /would remove.*review.*project/i,
  );
  expect(await snapshot()).toEqual(installed);
});
