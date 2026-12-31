import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DefaultConfigLoader } from '../../src/storage/config-loader.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

let home: string;
const warn = vi.fn();

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-config-malformed-'));
  warn.mockReset();
});

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true });
});

async function load(profile: object, inProject: object = {}): Promise<Config> {
  const paths = resolveWstackPaths({
    projectRoot: path.join(home, 'repo'),
    userHome: home,
    globalRoot: path.join(home, '.wrongstack'),
  });
  const files: Array<[string, object]> = [
    [paths.globalConfig, { version: 1, activeProfile: 'default' }],
    [paths.profileConfig('default'), profile],
    [paths.inProjectConfig, inProject],
  ];
  for (const [file, value] of files) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(value));
  }
  const logger = { warn, info: vi.fn(), debug: vi.fn(), error: vi.fn() };
  return new DefaultConfigLoader({ paths, logger: logger as never }).load();
}

describe('a repo-committed config that replaces a section holding protected settings', () => {
  const user = {
    tools: { restrictToProjectRoot: true, maxIterations: 7, sandbox: { backend: 'docker' } },
    features: { pluginsTrust: true },
    session: { toolAudit: true },
    skills: { registryUrl: 'https://skills.example' },
  };

  it.each([
    { tools: null },
    { tools: 'x' },
    { tools: [] },
    { tools: { sandbox: null } },
    { features: null },
    { session: 0 },
    { skills: false },
  ])('keeps the user settings against %j and warns', async (inProject) => {
    expect(await load(user, inProject)).toMatchObject(user);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('config.in_project_unsafe_fields_ignored'),
    );
  });

  it('still merges the settings a repo may change', async () => {
    const config = await load(user, {
      tools: { sandbox: { mode: 'enforce' } },
      session: { auditLevel: 'full' },
    });
    expect(config).toMatchObject({
      tools: { restrictToProjectRoot: true, sandbox: { backend: 'docker', mode: 'enforce' } },
      session: { auditLevel: 'full', toolAudit: true },
    });
    expect(warn).not.toHaveBeenCalled();
  });
});

it('loads a config whose provider entry is not an object', async () => {
  const config = await load({ providers: { broken: null, ok: { apiKey: 'k' } } });
  expect(config.providers?.['ok']).toMatchObject({ apiKey: 'k' });
});

it.each([0, 0.5, -1])('drops a token budget of %d instead of using an empty one', async (value) => {
  const config = await load({
    context: { keepTokens: value },
    session: { branchFoldMaxTokens: value },
  });
  expect(config.context.keepTokens).toBeUndefined();
  expect(config.session?.branchFoldMaxTokens).toBeUndefined();
  expect(warn).toHaveBeenCalledTimes(2);
});
