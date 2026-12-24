import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { doctorCmd } from '../src/subcommands/handlers/diag-doctor.js';
import { pluginCmd, usageCmd } from '../src/subcommands/handlers/plugin-usage.js';
import { projectsCmd } from '../src/subcommands/handlers/projects.js';
import { providersCmd } from '../src/subcommands/handlers/providers-models.js';
import { configCmd, sessionsCmd } from '../src/subcommands/handlers/sessions-config.js';

// F3208: these commands dropped --json and exited 0 with plain text, so a
// script failed later, on parsing.
let dir: string;
let out: string;
let err: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-json-flag-'));
  out = '';
  err = '';
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const summary = {
  id: 's1',
  title: 'First',
  startedAt: '2026-01-01T00:00:00Z',
  provider: 'p',
  model: 'm',
  tokenTotal: 7,
};

function deps(list: object[] = [summary]) {
  const write = (s: string) => {
    out += s;
  };
  const fork = vi.fn();
  return {
    cwd: dir,
    flags: { json: true },
    config: { provider: 'p', model: 'm', providers: {} },
    paths: { globalRoot: dir, profileConfig: () => path.join(dir, 'config.json') },
    modelsRegistry: { listProviders: vi.fn(async () => []) },
    renderer: {
      write,
      writeInfo: write,
      writeError: (s: string) => {
        err += s;
      },
    },
    sessionStore: { list: vi.fn(async () => list), fork },
  };
}

describe('--json on listing subcommands', () => {
  it('sessions prints the listed sessions', async () => {
    expect(await sessionsCmd([], deps() as never)).toBe(0);
    expect(JSON.parse(out)).toEqual({ sessions: [summary] });
  });

  it('sessions prints an empty list as JSON', async () => {
    expect(await sessionsCmd(['list'], deps([]) as never)).toBe(0);
    expect(JSON.parse(out)).toEqual({ sessions: [] });
  });

  it('projects prints the manifest, newest first, and an empty list without one', async () => {
    expect(await projectsCmd([], deps() as never)).toBe(0);
    expect(JSON.parse(out)).toEqual({ projects: [] });
    out = '';
    const older = { slug: 'a', root: '/a', lastSeen: '2026-01-01' };
    const newer = { slug: 'b', root: '/b', lastSeen: '2026-02-01' };
    await fs.writeFile(
      path.join(dir, 'projects.json'),
      JSON.stringify({ projects: [older, newer] }),
    );
    expect(await projectsCmd([], deps() as never)).toBe(0);
    expect(JSON.parse(out)).toEqual({ projects: [newer, older] });
  });

  it('usage prints the totals', async () => {
    expect(await usageCmd([], deps() as never)).toBe(0);
    expect(JSON.parse(out)).toEqual({ sessions: 1, totalTokens: 7 });
  });

  it.each([
    ['doctor', doctorCmd, []],
    ['providers', providersCmd, []],
    ['plugin', pluginCmd, ['list']],
    ['config history', configCmd, ['history']],
    ['sessions fork', sessionsCmd, ['fork']],
  ] as const)('%s refuses it before doing anything', async (name, command, args) => {
    const d = deps();
    expect(await command([...args], d as never)).toBe(1);
    expect(err).toContain(`wstack ${name}`);
    expect(err).toContain('--json');
    expect(out).toBe('');
    expect(d.sessionStore.fork).not.toHaveBeenCalled();
  });
});
