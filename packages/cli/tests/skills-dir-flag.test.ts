import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DefaultSkillLoader } from '@wrongstack/core/execution';
import { LAUNCH_SKILL_DIRS_ENV, withLaunchSkillDirs } from '@wrongstack/core/skills';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseArgs, repeatedFlagValues } from '../src/arg-parser.js';
import { resolveLaunchMcpServers } from '../src/boot/mcp-config-flag.js';
import { resolveLaunchSkillDirs } from '../src/boot/skills-dir-flag.js';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { skillsCmd } from '../src/subcommands/handlers/tools-skills.js';

let tmp: string;
let projectRoot: string;
let userHome: string;

async function writeSkill(base: string, name: string, description = `skill ${name}`) {
  const dir = path.join(base, name);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'SKILL.md'),
    `---\nname: ${name}\ndescription: ${description}\n---\nbody of ${name}\n`,
  );
}

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-dir-flag-'));
  projectRoot = path.join(tmp, 'proj');
  userHome = path.join(tmp, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(userHome, { recursive: true });
});
afterEach(async () => {
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('parseArgs — repeatable value flags', () => {
  it('keeps every --skills-dir, in order, in both spellings', () => {
    const { flags, positional } = parseArgs([
      '--skills-dir',
      '/a',
      '--skills-dir=/b',
      '--skills-dir',
      'c',
      'do the task',
    ]);
    expect(repeatedFlagValues(flags, 'skills-dir')).toEqual(['/a', '/b', 'c']);
    expect(positional).toEqual(['do the task']);
  });

  it('keeps every --mcp-config', () => {
    const { flags } = parseArgs(['--mcp-config', 'one.json', '--mcp-config', '{"x":{}}']);
    expect(repeatedFlagValues(flags, 'mcp-config')).toEqual(['one.json', '{"x":{}}']);
  });

  it('a trailing bare repeat keeps earlier values and reads as an empty entry', () => {
    const { flags } = parseArgs(['--skills-dir', '/a', '--skills-dir']);
    expect(repeatedFlagValues(flags, 'skills-dir')).toEqual(['/a', '']);
    expect(repeatedFlagValues(parseArgs(['--skills-dir']).flags, 'skills-dir')).toEqual(['']);
    const leading = parseArgs(['--skills-dir', '--skills-dir', '/a']).flags;
    expect(repeatedFlagValues(leading, 'skills-dir')).toEqual(['', '/a']);
  });

  it('other value flags keep last-one-wins', () => {
    const { flags } = parseArgs(['--model', 'a', '--model', 'b']);
    expect(flags['model']).toBe('b');
  });
});

describe('resolveLaunchSkillDirs', () => {
  it('resolves relative paths, merges the env list after the flags, dedupes, and writes the env back', async () => {
    const a = path.join(tmp, 'a');
    const b = path.join(tmp, 'b');
    await fs.mkdir(a);
    await fs.mkdir(b);
    const env: NodeJS.ProcessEnv = { [LAUNCH_SKILL_DIRS_ENV]: [b, a].join(path.delimiter) };
    const { flags } = parseArgs(['--skills-dir', 'a', '--skills-dir', a]);
    const dirs = await resolveLaunchSkillDirs(flags, { cwd: tmp, env });
    expect(dirs).toEqual([a, b]);
    expect(env[LAUNCH_SKILL_DIRS_ENV]).toBe([a, b].join(path.delimiter));
  });

  it('warns and skips a missing folder or a file, and the run continues', async () => {
    const good = path.join(tmp, 'good');
    const file = path.join(tmp, 'file.txt');
    await fs.mkdir(good);
    await fs.writeFile(file, 'x');
    const warnings: string[] = [];
    const env: NodeJS.ProcessEnv = {};
    const { flags } = parseArgs([
      '--skills-dir',
      path.join(tmp, 'missing'),
      '--skills-dir',
      file,
      '--skills-dir',
      good,
    ]);
    const dirs = await resolveLaunchSkillDirs(flags, {
      cwd: tmp,
      env,
      warn: (m) => warnings.push(m),
    });
    expect(dirs).toEqual([good]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('not found; skipped');
    expect(warnings[1]).toContain('not a folder; skipped');
    expect(env[LAUNCH_SKILL_DIRS_ENV]).toBe(good);
  });

  it('clears the env when nothing usable is left', async () => {
    const env: NodeJS.ProcessEnv = { [LAUNCH_SKILL_DIRS_ENV]: path.join(tmp, 'gone') };
    expect(await resolveLaunchSkillDirs({}, { cwd: tmp, env })).toEqual([]);
    expect(env[LAUNCH_SKILL_DIRS_ENV]).toBeUndefined();
  });

  it('rejects a --skills-dir with no path', async () => {
    await expect(
      resolveLaunchSkillDirs(parseArgs(['--skills-dir']).flags, { cwd: tmp, env: {} }),
    ).rejects.toThrow('--skills-dir needs a folder path');
  });

  it('is ignored with a warning under --safe-mode, which turns skills off', async () => {
    const a = path.join(tmp, 'a');
    await fs.mkdir(a);
    const warnings: string[] = [];
    const env: NodeJS.ProcessEnv = {};
    const { flags } = parseArgs(['--safe-mode', '--skills-dir', a]);
    const dirs = await resolveLaunchSkillDirs(flags, {
      cwd: tmp,
      env,
      warn: (m) => warnings.push(m),
    });
    expect(dirs).toEqual([]);
    expect(env[LAUNCH_SKILL_DIRS_ENV]).toBeUndefined();
    expect(warnings.join('')).toContain('--safe-mode');
  });
});

describe('per-run skill folders in the skill loader', () => {
  it('are additive, and lose a name clash to project/user/configured folders but beat bundled', async () => {
    const shared = path.join(tmp, 'shared');
    const configured = path.join(tmp, 'configured');
    const bundled = path.join(tmp, 'bundled');
    await writeSkill(shared, 'only-shared');
    await writeSkill(shared, 'clash-project');
    await writeSkill(shared, 'clash-user');
    await writeSkill(shared, 'clash-config');
    await writeSkill(shared, 'clash-bundled', 'from shared');
    await writeSkill(path.join(projectRoot, '.wrongstack', 'skills'), 'clash-project');
    await writeSkill(path.join(userHome, '.agents', 'skills'), 'clash-user');
    await writeSkill(configured, 'clash-config');
    await writeSkill(bundled, 'clash-bundled', 'from bundled');
    await writeSkill(bundled, 'only-bundled');

    const env: NodeJS.ProcessEnv = {};
    await resolveLaunchSkillDirs(parseArgs(['--skills-dir', shared]).flags, { cwd: tmp, env });
    const loader = new DefaultSkillLoader({
      paths: resolveWstackPaths({ projectRoot, userHome }),
      bundledDir: bundled,
      extraDirs: withLaunchSkillDirs([configured], env),
    });
    const byName = new Map((await loader.list()).map((s) => [s.name, s]));

    expect(byName.get('only-shared')?.source).toBe('extra');
    expect(byName.get('only-shared')?.path).toBe(path.join(shared, 'only-shared', 'SKILL.md'));
    expect(byName.get('only-bundled')?.source).toBe('bundled');
    expect(byName.get('clash-project')?.source).toBe('project');
    expect(byName.get('clash-user')?.originTool).toBe('agents');
    expect(byName.get('clash-config')?.path).toBe(
      path.join(configured, 'clash-config', 'SKILL.md'),
    );
    expect(byName.get('clash-bundled')?.description).toBe('from shared');
    const shadowedNames = loader
      .diagnostics()
      .shadowed.map((s) => s.name)
      .sort();
    expect(shadowedNames).toEqual(['clash-bundled', 'clash-config', 'clash-project', 'clash-user']);
  });
});

describe('wstack skills list --json', () => {
  it('prints each skill with its source and folder, plus the per-run folders', async () => {
    const shared = path.join(tmp, 'shared');
    await writeSkill(shared, 'team-review', 'Review *carefully* with the team_rules');
    const previous = process.env[LAUNCH_SKILL_DIRS_ENV];
    try {
      await resolveLaunchSkillDirs(parseArgs(['--skills-dir', shared]).flags, { cwd: tmp });
      const loader = new DefaultSkillLoader({
        paths: resolveWstackPaths({ projectRoot, userHome }),
        extraDirs: withLaunchSkillDirs(undefined),
      });
      const out: string[] = [];
      const deps = {
        config: { features: { skills: true } },
        renderer: {
          write: () => {
            throw new Error('JSON must not go through the markdown renderer');
          },
          writeLine: (text: string) => out.push(text),
        },
        skillLoader: loader,
        flags: { json: true },
      } as unknown as SubcommandDeps;
      expect(await skillsCmd(['list'], deps)).toBe(0);
      const doc = JSON.parse(out.join('\n'));
      expect(doc.enabled).toBe(true);
      expect(doc.launchDirs).toEqual([shared]);
      const skill = doc.skills.find((s: { name: string }) => s.name === 'team-review');
      expect(skill).toEqual({
        name: 'team-review',
        description: 'Review *carefully* with the team_rules',
        source: 'extra',
        dir: shared,
        path: path.join(shared, 'team-review', 'SKILL.md'),
      });
      expect(doc.shadowed).toEqual([]);
    } finally {
      if (previous === undefined) delete process.env[LAUNCH_SKILL_DIRS_ENV];
      else process.env[LAUNCH_SKILL_DIRS_ENV] = previous;
    }
  });
});

describe('repeated --mcp-config', () => {
  it('merges the documents in order; a later server replaces a same-named earlier one', async () => {
    const one = path.join(tmp, 'one.json');
    await fs.writeFile(
      one,
      JSON.stringify({ mcpServers: { a: { command: 'a1' }, b: { command: 'b1' } } }),
    );
    const { flags } = parseArgs([
      '--mcp-config',
      one,
      '--mcp-config',
      '{"mcpServers":{"b":{"command":"b2"},"c":{"type":"http","url":"https://x/mcp"}}}',
    ]);
    const servers = await resolveLaunchMcpServers(flags, tmp);
    expect(servers?.['a']).toMatchObject({ command: 'a1' });
    expect(servers?.['b']).toMatchObject({ command: 'b2' });
    expect(servers?.['c']).toMatchObject({ transport: 'streamable-http' });
  });
});
