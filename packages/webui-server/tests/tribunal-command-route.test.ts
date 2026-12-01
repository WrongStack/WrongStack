import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SlashCommand, TaskResult, TaskSpec } from '@wrongstack/contracts/types';
import { projectSlug } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { handleCommandRoute } from '../src/server/command-routes.js';
import { portableCommandRoute } from '../src/server/portable-command-route.js';

const ws = {} as WebSocket;
let repo: string;
let home: string;

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

beforeEach(async () => {
  repo = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-route-repo-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-route-home-'));
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('config', 'user.email', 'tribunal@example.test');
  git('config', 'user.name', 'tribunal test');
  await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 1;\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'initial');
  await fs.writeFile(path.join(repo, 'a.ts'), 'export const a = 2;\n');
  git('commit', '-q', '-am', 'change');
});

afterEach(async () => {
  await fs.rm(repo, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

/** A Director whose reviewer files no claims, released by the test. */
function gatedDirector() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let spawned = 0;
  const director = {
    spawn: async () => `sub-${++spawned}`,
    assign: async (task: TaskSpec) => task.id,
    awaitTasks: async (ids: string[]) => {
      await gate;
      return ids.map(
        (id): TaskResult => ({
          subagentId: 'x',
          taskId: id,
          status: 'success',
          result: JSON.stringify({ candidates: [] }),
          iterations: 1,
          toolCalls: 0,
          durationMs: 1,
        }),
      );
    },
    terminate: async () => undefined,
  };
  return { director, release, spawned: () => spawned };
}

function engine(opts: { director?: unknown; hostCommands?: SlashCommand[] }) {
  const sent: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const ctx = portableCommandRoute({
    getSessionStore: () => undefined,
    getProjectRoot: () => repo,
    getContext: () => ({ cwd: repo, session: { id: 'tab-1' }, provider: { id: 'p' }, model: 'm' }),
    getConfigStore: () =>
      ({ get: () => ({ provider: 'p', model: 'm', fallbackAuto: false }) }) as never,
    getPaths: () =>
      ({
        globalRoot: home,
        projectSlug: projectSlug(repo),
        projectRoot: repo,
        projectDir: path.join(home, 'projects', projectSlug(repo)),
      }) as never,
    ...(opts.director !== undefined
      ? { ensureReviewDirector: async () => opts.director as never }
      : {}),
    ...(opts.hostCommands ? { hostCommands: () => opts.hostCommands ?? [] } : {}),
    send: (_ws, message) => sent.push(message as never),
  });
  const run = (args: string, requestId: string) =>
    handleCommandRoute(ctx, ws, {
      type: 'command.run',
      payload: { name: 'tribunal', args, requestId, sessionId: 'tab-1' },
    } as never);
  const result = (requestId: string) =>
    sent.find((m) => m.type === 'command.result' && m.payload['requestId'] === requestId)?.payload;
  return { ctx, run, result };
}

describe('/tribunal on an engine without a terminal', () => {
  it('is served only when the engine has a review Director', async () => {
    expect((await engine({}).ctx.getCommands()).map((c) => c.name)).not.toContain('tribunal');
    const names = (await engine({ director: null }).ctx.getCommands()).map((c) => c.name);
    expect(names.filter((name) => name === 'tribunal')).toHaveLength(1);
  });

  it("keeps the host's own /tribunal instead of adding a second one", async () => {
    const own: SlashCommand = { name: 'tribunal', description: 'cli', run: async () => ({}) };
    const commands = await engine({ director: null, hostCommands: [own] }).ctx.getCommands();
    expect(commands.filter((c) => c.name === 'tribunal')).toEqual([own]);
  });

  it('runs a review through command.run and refuses a second one while it runs', async () => {
    const { director, release, spawned } = gatedDirector();
    const { run, result } = engine({ director });

    const first = run('HEAD --no-save', 'r1');
    await expect.poll(spawned, { timeout: 10_000 }).toBe(1);
    await run('HEAD --no-save', 'r2');
    expect(result('r2')?.['message']).toMatch(/already running/);

    release();
    await first;
    expect(result('r1')?.['error']).toBeUndefined();
    expect(result('r1')?.['message']).toContain('No defects survived verification.');

    // The guard is released with the run.
    await run('HEAD --no-save', 'r3');
    expect(result('r3')?.['message']).toContain('No defects survived verification.');
  });

  it('says so when the engine has no fleet', async () => {
    const { run, result } = engine({ director: null });
    await run('HEAD', 'r1');
    expect(result('r1')?.['message']).toMatch(/needs the agent fleet/);
  });
});
