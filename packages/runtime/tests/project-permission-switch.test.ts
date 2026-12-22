import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config, Tool } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createProjectPermissionPolicy,
  prepareProjectPermissionSwitch,
} from '../src/project-permission-policy.js';

const write = {
  name: 'write',
  permission: 'confirm',
  mutating: true,
  capabilities: ['fs.write'],
} as unknown as Tool;

const deploy = {
  name: 'deploy',
  permission: 'confirm',
  mutating: true,
  subjectKey: 'target',
  capabilities: ['net.outbound'],
} as unknown as Tool;

describe('prepareProjectPermissionSwitch', () => {
  let root: string;
  let first: string;
  let second: string;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-permission-switch-'));
    first = path.join(root, 'first');
    second = path.join(root, 'second');
    for (const dir of [first, second])
      await fs.mkdir(path.join(dir, '.wrongstack'), { recursive: true });
    await fs.writeFile(
      path.join(root, 'first-trust.json'),
      JSON.stringify({ write: { allow: ['**'] }, deploy: { allow: ['prod'] } }),
    );
  });
  afterEach(() => fs.rm(root, { recursive: true, force: true }));

  const rules = (value: string) =>
    fs.writeFile(path.join(second, '.wrongstack', 'directory-rules.json'), value);
  const policy = () =>
    createProjectPermissionPolicy({
      projectRoot: first,
      trustFile: path.join(root, 'first-trust.json'),
      config: {} as Config,
    })();
  const target = () => ({
    projectRoot: second,
    trustFile: path.join(root, 'second-trust.json'),
  });
  const decide = async (p: ReturnType<typeof policy>, projectRoot: string, tool = write) =>
    (
      await p.evaluate(tool, tool === write ? { path: 'src/a.ts' } : { target: 'prod' }, {
        projectRoot,
        cwd: projectRoot,
        workingDir: projectRoot,
        meta: {},
        hasRead: () => true,
        provider: { id: 'p' },
      } as never)
    ).permission;

  it('puts the directory rules and trust file of the target in force', async () => {
    await rules(
      JSON.stringify({ schemaVersion: 1, rules: [{ directory: 'src/**', denyTools: ['write'] }] }),
    );
    const live = policy();
    expect(await decide(live, first)).toBe('auto');

    const apply = prepareProjectPermissionSwitch(live, target());
    expect(await decide(live, first)).toBe('auto');
    apply();
    expect(await decide(live, second)).toBe('deny');
  });

  it('does not carry the trust of the old project over', async () => {
    const live = policy();
    expect(await decide(live, first, deploy)).toBe('auto');
    prepareProjectPermissionSwitch(live, target())();
    expect(await decide(live, second, deploy)).toBe('confirm');
  });

  it('drops one-off approvals given in the old project', async () => {
    const live = policy();
    prepareProjectPermissionSwitch(live, target())();
    expect(await decide(live, second, deploy)).toBe('confirm');
    live.allowOnce({ tool: 'deploy', pattern: 'prod' });
    prepareProjectPermissionSwitch(live, target())();
    expect(await decide(live, second, deploy)).toBe('confirm');
  });

  it('refuses an invalid rule file and leaves the old rules in force', async () => {
    await rules('{ broken');
    const live = policy();
    expect(() => prepareProjectPermissionSwitch(live, target())).toThrow(
      /Invalid directory permission policy/,
    );
    expect(await decide(live, first)).toBe('auto');
  });
});
