import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LoomLibrary } from '@wrongstack/loom';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * A profile's tool or skill name that the host does not have is dropped
 * silently at run time, so the bundled profiles are checked against what a
 * clean install of this CLI really offers (`wstack tools catalog`,
 * `wstack skills`), with an empty home and no project skills.
 */

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist/index.js');
let root: string;
let tools: Set<string>;
let skills: Set<string>;

function cli(args: string[]): unknown {
  const env = { ...process.env, WRONGSTACK_HOME: path.join(root, 'home') };
  const text = execFileSync(process.execPath, [CLI, ...args], {
    cwd: path.join(root, 'project'),
    env,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60_000,
  });
  return JSON.parse(text);
}

beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-bundled-catalog-'));
  mkdirSync(path.join(root, 'project'), { recursive: true });
  tools = new Set(
    (cli(['tools', 'catalog', '--json']) as { tools: { name: string }[] }).tools.map((t) => t.name),
  );
  skills = new Set(
    (cli(['skills', '--json']) as { skills: { name: string }[] }).skills.map((s) => s.name),
  );
}, 120_000);

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('bundled Loom profiles', () => {
  it('name only tools and skills a clean install has', async () => {
    expect(tools.size).toBeGreaterThan(20);
    const library = new LoomLibrary({
      userRoot: path.join(root, 'home', 'loom'),
      projectRoot: path.join(root, 'project', '.wrongstack', 'loom'),
      revisionsRoot: { user: path.join(root, 'rev-user'), project: path.join(root, 'rev-project') },
    });
    const profiles = (await library.list('profile')).filter((p) => p.ref.tier === 'bundled');
    expect(profiles.length).toBeGreaterThanOrEqual(8);
    const missing: string[] = [];
    for (const item of profiles) {
      const { profile } = await library.loadProfile(`bundled:${item.ref.id}`, 'bundled');
      for (const tool of profile.tools ?? [])
        if (!tools.has(tool)) missing.push(`${profile.id}: tool ${tool}`);
      for (const skill of profile.skills ?? [])
        if (!skills.has(skill)) missing.push(`${profile.id}: skill ${skill}`);
    }
    expect(missing).toEqual([]);
  });

  it('are all named in `wstack loom --help`, building blocks aside', async () => {
    const { LOOM_USAGE } = await import('../src/subcommands/handlers/loom-usage.js');
    const { renderFocusedHelpToString } = await import(
      '../src/subcommands/handlers/per-subcommand-help.js'
    );
    expect(renderFocusedHelpToString('loom')).toBe(LOOM_USAGE);
    const library = new LoomLibrary({
      userRoot: path.join(root, 'home', 'loom'),
      projectRoot: path.join(root, 'project', '.wrongstack', 'loom'),
      revisionsRoot: { user: path.join(root, 'rev-user'), project: path.join(root, 'rev-project') },
    });
    const unnamed: string[] = [];
    for (const item of await library.list('pipeline')) {
      if (item.ref.tier !== 'bundled') continue;
      const { pipeline } = await library.loadPipeline(`bundled:${item.ref.id}`);
      if (pipeline.tags.includes('building-block')) continue;
      if (!new RegExp(`\\b${item.ref.id}\\b`).test(LOOM_USAGE)) unnamed.push(item.ref.id);
    }
    expect(unnamed).toEqual([]);
  });
});
