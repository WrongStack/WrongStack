import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SubagentConfig, TaskResult, TaskSpec } from '@wrongstack/contracts/types';
import type { Context } from '@wrongstack/core/agent';
import { projectSlug } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SlashCommandContext } from '../src/slash-commands/command-context.js';
import { buildTribunalCommand, parseTribunalArgs } from '../src/slash-commands/tribunal.js';
import { createFleetCommandHandlers } from '../src/wiring/fleet-command-handlers.js';

let repo: string;
let home: string;

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

beforeEach(async () => {
  repo = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-cmd-repo-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-cmd-home-'));
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('config', 'user.email', 'tribunal@example.test');
  git('config', 'user.name', 'tribunal test');
  await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 1;\n');
  await fs.writeFile(path.join(repo, 'peer.ts'), 'export const p = 1;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'initial');
});

afterEach(async () => {
  await fs.rm(repo, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

async function recordAuthors(entries: Array<{ filePath: string; sessionId: string }>) {
  const dir = path.join(home, 'projects', projectSlug(repo));
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'file-authors.json'),
    JSON.stringify({
      projectRoot: repo,
      entries: entries.map((e) => ({
        ...e,
        action: 'edit',
        agentId: 'leader',
        timestamp: new Date().toISOString(),
      })),
    }),
  );
}

function makeDirector(reply: (config: SubagentConfig) => string) {
  const spawned: Array<{ config: SubagentConfig; task?: string }> = [];
  const tasks = new Map<string, number>();
  return {
    spawned,
    director: {
      spawn: async (config: SubagentConfig) => {
        spawned.push({ config });
        return `sub-${spawned.length}`;
      },
      assign: async (task: TaskSpec) => {
        const index = Number(task.subagentId!.slice(4)) - 1;
        spawned[index]!.task = task.description;
        tasks.set(task.id, index);
        return task.id;
      },
      awaitTasks: async (ids: string[]) =>
        ids.map((id): TaskResult => {
          const entry = spawned[tasks.get(id)!]!;
          return {
            subagentId: 'x',
            taskId: id,
            status: 'success',
            result: reply(entry.config),
            iterations: 1,
            toolCalls: 0,
            durationMs: 1,
          };
        }),
      terminate: async () => undefined,
    },
  };
}

function setup(director: unknown) {
  const info: string[] = [];
  const opts = {
    paths: {
      globalRoot: home,
      projectSlug: projectSlug(repo),
      projectRoot: repo,
      projectDir: path.join(home, 'projects', projectSlug(repo)),
    },
    configStore: { get: () => ({ provider: 'p', model: 'm', fallbackAuto: false }) },
    renderer: { writeInfo: (text: string) => info.push(text) },
    ensureReviewDirector: async () => director,
  } as unknown as SlashCommandContext;
  const ctx = {
    cwd: repo,
    session: { id: '2026-12-01/sess_ME' },
    provider: { id: 'p' },
    model: 'm',
  } as unknown as Context;
  return { command: buildTribunalCommand(opts), ctx, info };
}

describe('parseTribunalArgs', () => {
  it('separates target words from flags', () => {
    expect(parseTribunalArgs('main..HEAD --plausible --max 3 --no-save')).toEqual({
      words: ['main..HEAD'],
      showPlausible: true,
      maxFindings: 3,
      persist: false,
    });
    expect(parseTribunalArgs('--max zero').error).toMatch(/positive integer/);
  });
});

describe('/tribunal', () => {
  it('explains a bad target instead of reviewing', async () => {
    const { command, ctx } = setup(null);
    const out = await command.run('pr 12', ctx);
    expect(out?.message).toMatch(/pull request targets are not supported/);
  });

  it('says so when the host has no fleet', async () => {
    const { command, ctx } = setup(null);
    expect((await command.run('HEAD', ctx))?.message).toMatch(/needs the agent fleet/);
  });

  it('asks for a target when this session wrote nothing', async () => {
    const { command, ctx } = setup(makeDirector(() => '').director);
    await recordAuthors([{ filePath: path.join(repo, 'a.ts'), sessionId: 'someone-else' }]);
    expect((await command.run('', ctx))?.message).toMatch(/has not written any files/);
  });

  it('reviews only the files this session wrote, not a peer edit beside them', async () => {
    await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 2;\n');
    await fs.writeFile(path.join(repo, 'peer.ts'), 'export const p = 2;\n');
    await recordAuthors([
      { filePath: 'a.ts', sessionId: '2026-12-01/sess_ME' },
      { filePath: path.join(repo, 'peer.ts'), sessionId: '2026-12-01/sess_PEER' },
    ]);
    const { director, spawned } = makeDirector(() => JSON.stringify({ candidates: [] }));
    const { command, ctx, info } = setup(director);
    const out = await command.run('--no-save', ctx);

    expect(out?.message).toContain('No defects survived verification.');
    expect(spawned).toHaveLength(1);
    expect(spawned[0]?.task).toContain('### a.ts');
    expect(spawned[0]?.task).not.toContain('peer.ts');
    expect(info.some((line) => line.startsWith('⚖️ review:'))).toBe(true);
  });

  it('resolves owned paths against the repository root when cwd is a subdirectory', async () => {
    await fs.mkdir(path.join(repo, 'sub'));
    await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 3;\n');
    await recordAuthors([{ filePath: 'a.ts', sessionId: '2026-12-01/sess_ME' }]);
    const { director, spawned } = makeDirector(() => JSON.stringify({ candidates: [] }));
    const { command, ctx } = setup(director);
    (ctx as { cwd: string }).cwd = path.join(repo, 'sub');
    await command.run('--no-save', ctx);
    expect(spawned[0]?.task).toContain('### a.ts');
  });

  it('ignores a signal left aborted by an earlier interrupted turn', async () => {
    await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 4;\n');
    await recordAuthors([{ filePath: 'a.ts', sessionId: '2026-12-01/sess_ME' }]);
    const { director, spawned } = makeDirector(() => JSON.stringify({ candidates: [] }));
    const { command, ctx } = setup(director);
    const stale = new AbortController();
    stale.abort();
    (ctx as { signal?: AbortSignal }).signal = stale.signal;
    const out = await command.run('--no-save', ctx);
    expect(out?.message).not.toContain('cancelled');
    expect(spawned).toHaveLength(1);
  });
});

describe('CLI fleet wiring', () => {
  it('hands /tribunal the live fleet director', async () => {
    const director = { id: 'live-director' };
    const handlers = createFleetCommandHandlers({
      multiAgentHost: { ensureDirector: async () => director } as never,
      getDirector: () => null,
      events: {} as never,
      getSessionId: () => 'session',
      fleetRoot: home,
    });
    expect(await handlers.ensureReviewDirector?.()).toBe(director);
  });
});
