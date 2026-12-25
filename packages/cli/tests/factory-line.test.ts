/**
 * The whole line, from a request to a merge and a pull request, with the real
 * commands, engines and git. Only the model, `gh` and the hosting are fake: the
 * remote is a local bare repository behind a github.com address.
 *
 * Each stage has its own tests. This one looks at what gets lost between them.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { EventBus } from '@wrongstack/contracts/kernel';
import { ensureProjectIdentity, resolveWstackPaths } from '@wrongstack/core/utils';
import { SddRunRegistry } from '@wrongstack/sdd';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { getSddRuntimeStateForCli } from '../src/cli-main-helpers.js';
import { createGoalHost } from '../src/goal-host.js';
import { trySaveSpecFromAIOutput, trySaveTasksFromAIOutput } from '../src/services/sdd-runtime.js';
import { buildGoalCommand } from '../src/slash-commands/goal.js';
import { buildIntakeCommand } from '../src/slash-commands/intake.js';
import { buildSddCommand } from '../src/slash-commands/sdd.js';
import { createSddHandlers } from '../src/wiring/sdd-handlers.js';

// The board of the run stays in a file: no Kanban service is started for a test.
vi.mock('@wrongstack/sdd', async (original) => {
  const real = await original<typeof import('@wrongstack/sdd')>();
  return {
    ...real,
    startSddRun: (options: Parameters<typeof real.startSddRun>[0]) =>
      real.startSddRun({ ...options, controlTransport: 'legacy-file' }),
  };
});

const HOSTED = 'https://github.com/acme/demo.git';
const CONSTRAINT = 'no new dependency';
const json = (value: unknown) => `\`\`\`json\n${JSON.stringify(value)}\n\`\`\``;

let base = '';
let project = '';
let bare = '';
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: project, encoding: 'utf8', windowsHide: true }).trim();
const read = (file: string) => fs.readFile(path.join(project, file), 'utf8');

beforeEach(async () => {
  base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'factory-line-')));
  project = path.join(base, 'project');
  bare = path.join(base, 'remote.git');
  const tools = path.join(base, 'tools');
  await fs.mkdir(path.join(project, 'src'), { recursive: true });
  await fs.mkdir(tools);
  // Keeps every call in a file: the test reads what would have been published.
  await fs.writeFile(
    path.join(tools, 'gh.cjs'),
    `const a = process.argv.slice(2);
require('node:fs').appendFileSync(__dirname + '/calls.jsonl', JSON.stringify(a) + '\\n');
if (a[1] === 'create') console.log('https://github.com/acme/demo/pull/1');
`,
  );
  await fs.writeFile(path.join(tools, 'gh.cmd'), '@node "%~dp0gh.cjs" %*\r\n');
  await fs.writeFile(
    path.join(tools, 'gh'),
    '#!/bin/sh\nexec node "$(dirname "$0")/gh.cjs" "$@"\n',
    {
      mode: 0o755,
    },
  );
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  vi.stubEnv(key, `${tools}${path.delimiter}${process.env[key]}`);

  // The test script loads every module, so a broken one makes it fail.
  await fs.writeFile(
    path.join(project, 'package.json'),
    JSON.stringify({ name: 'demo', type: 'module', scripts: { test: 'node test.mjs' } }),
  );
  await fs.writeFile(
    path.join(project, 'test.mjs'),
    "import { readdirSync } from 'node:fs';\nfor (const f of readdirSync('src')) await import('./src/' + f);\n",
  );
  await fs.writeFile(path.join(project, 'src', 'base.mjs'), 'export const base = 1;\n');
  await fs.writeFile(path.join(project, '.gitignore'), '.wrongstack/\n');
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'T');
  git('config', 'user.email', 't@example.test');
  git('config', 'core.autocrlf', 'false');
  await ensureProjectIdentity(project);
  git('add', '-A');
  git('commit', '-qm', 'init');
  git('init', '-q', '--bare', '-b', 'main', bare);
  git('remote', 'add', 'origin', HOSTED);
  git('config', `url.${bare.replaceAll('\\', '/')}.insteadOf`, HOSTED);
  git('push', '-q', 'origin', 'main');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await removeProjectFixtureDirectory(base, { maxRetries: 20, retryDelay: 250 });
});

/** One model for all roles; it does only what its prompt tells it. */
function fakeModel() {
  const seen: Array<{ role: 'worker' | 'judge' | 'goal' | 'planner'; prompt: string }> = [];
  let made = 0;
  const factory = async (config: { cwd?: string | undefined; name?: string | undefined }) => ({
    events: new EventBus(),
    dispose: async () => {},
    agent: {
      run: async (input: string | Array<{ text: string }>) => {
        const prompt = typeof input === 'string' ? input : input.map((part) => part.text).join('');
        const say = (finalText: string) => ({ status: 'done', finalText, iterations: 1 });
        if (prompt.includes('strict acceptance reviewer')) {
          seen.push({ role: 'judge', prompt });
          return say('VERDICT: PASS');
        }
        if (prompt.includes('expert software project planner')) {
          seen.push({ role: 'planner', prompt });
          const file = /GOAL: Create (src\/\w+\.mjs)/.exec(prompt)?.[1];
          const task = { title: `Create ${file}`, description: `Create ${file}.`, type: 'feature' };
          return say(
            json([
              {
                name: 'Build it',
                description: 'All of it',
                priority: 'high',
                estimateHours: 1,
                parallelizable: false,
                tasks: [{ ...task, priority: 'high', estimateHours: 1 }],
              },
            ]),
          );
        }
        const role = prompt.includes('SDD PARALLEL EXECUTION') ? 'worker' : 'goal';
        seen.push({ role, prompt });
        const file = /Create (src\/\w+\.mjs)/.exec(prompt)?.[1] ?? 'src/unknown.mjs';
        await fs.writeFile(
          path.join(config.cwd ?? project, file),
          `export const made = ${++made};\n`,
        );
        return say(`Created ${file}.`);
      },
    },
  });
  return { seen, host: { makeSubagentFactory: () => factory } };
}

it('carries a request through specification, tasks, merge and pull request', async () => {
  const paths = resolveWstackPaths({
    projectRoot: project,
    globalRoot: path.join(base, 'home', '.wrongstack'),
  });
  const events = new EventBus();
  const model = fakeModel();
  const session = { id: 'session-1' };
  const questions: string[] = [];
  const goalHost = createGoalHost({
    multiAgentHost: model.host as never,
    getConfig: () => ({}) as never,
    events,
    storeDir: paths.projectAutophase,
    projectRoot: project,
    getSessionId: () => session.id,
  });
  const options = {
    sddSessionTransport: 'legacy-file',
    projectRoot: project,
    context: { projectRoot: project, meta: {} },
    paths,
    confirm: async (question: string) => {
      questions.push(question);
      return true;
    },
    onGoalStart: goalHost.onGoalStart,
    getGoalRunner: goalHost.getGoalRunner,
    ...createSddHandlers({
      wpaths: paths,
      projectRoot: project,
      events,
      sessionRef: { current: undefined },
      session,
      renderer: { write: () => {} },
      multiAgentHost: model.host,
      config: {},
      brain: undefined,
      agent: { ctx: {} },
      sddRunRegistry: new SddRunRegistry(),
      getSddRuntimeState: getSddRuntimeStateForCli,
    }),
  } as never;
  const intake = (args: string) => buildIntakeCommand(options).run(args, {} as never);
  const sdd = (args: string) => buildSddCommand(options).run(args, {} as never);
  const goal = (args: string) => buildGoalCommand(options).run(args, {} as never);

  // Request → interview → specification → tasks.
  const recorded = (await intake(`Export rows as CSV. Constraint: ${CONSTRAINT}.`))?.message ?? '';
  const id = recorded.match(/reqi_\w+/)?.[0] ?? '';
  expect(recorded).toContain(`/sdd new --from ${id}`);
  expect((await sdd(`new --from ${id}`))?.runText).toContain(CONSTRAINT);
  const requirement = (n: number, file: string) => ({
    id: `REQ-${n}`,
    type: 'functional',
    priority: 'high',
    description: `Make ${file}`,
    acceptanceCriteria: [`${file} exports a value`],
  });
  // The planner names the constraint nowhere, as a real one may.
  expect(
    await trySaveSpecFromAIOutput(
      json({
        title: 'CSV export',
        overview: 'Finance needs the rows every month.',
        sections: [],
        requirements: [requirement(1, 'src/writer.mjs'), requirement(2, 'src/reader.mjs')],
      }),
    ),
  ).toBe(true);
  expect((await sdd('approve'))?.message).toContain('approved');
  const task = (n: number, file: string, dependsOn: string[]) => ({
    id: `t${n}`,
    title: `Add ${file}`,
    description: `Create ${file}.`,
    type: 'feature',
    priority: 'high',
    estimateHours: 1,
    dependsOn,
    specRequirementId: `REQ-${n}`,
  });
  expect(
    await trySaveTasksFromAIOutput(
      json([task(1, 'src/writer.mjs', []), task(2, 'src/reader.mjs', ['t1'])]),
    ),
  ).toBe(true);

  // Tasks → worktrees → reviewer → main.
  expect((await sdd('parallel 2'))?.message).toContain('2 done · 0 failed');
  expect((await sdd('status'))?.message).toMatch(/Phase:.*Done/i);
  for (const role of ['worker', 'judge'] as const) {
    const prompts = model.seen.filter((entry) => entry.role === role);
    expect(prompts).toHaveLength(2);
    for (const { prompt } of prompts)
      for (const fact of [CONSTRAINT, id, 'Finance needs the rows']) expect(prompt).toContain(fact);
  }
  expect(await read('src/writer.mjs')).toContain('made');
  expect(await read('src/reader.mjs')).toContain('made');
  expect(git('status', '--porcelain')).toBe('');
  expect(git('log', '--format=%s').split('\n')).toHaveLength(3);

  // Goal → review → one into main, one published.
  const finish = async (text: string) => {
    const ended = new Promise<string>((resolve) => {
      const bus = events as unknown as {
        on(event: string, handler: (payload: { graphId: string }) => void): void;
      };
      bus.on('graph.completed', ({ graphId }) => resolve(graphId));
      bus.on('graph.failed', () => resolve('failed'));
    });
    expect((await goal(`start ${text}`))?.message).toContain('Goal started');
    const goalId = await ended;
    await vi.waitFor(() => expect(goalHost.getGoalRunner()).toBeNull(), { timeout: 30_000 });
    return goalId;
  };
  const first = await finish('Create src/importer.mjs');
  const review = (await goal(`review ${first}`))?.message ?? '';
  expect(review).toContain('src/importer.mjs (+1 -0)');
  expect(review).toContain('The final check passed');
  await expect(read('src/importer.mjs')).rejects.toThrow();
  const merged = (await goal(`merge ${first}`))?.message ?? '';
  expect(merged).toContain('into "main"');
  expect(merged).toContain('The tests passed');
  expect(await read('src/importer.mjs')).toContain('made');

  // Commits of main that nobody published hold the pull request back.
  const second = await finish('Create src/exporter.mjs');
  expect((await goal(`pr ${second}`))?.message).toContain('Push "main" first');
  // The fake answered, so the real `gh` cannot be what the next call reaches.
  await fs.access(path.join(base, 'tools', 'calls.jsonl'));
  git('push', '-q', 'origin', 'main');
  expect((await goal(`pr ${second}`))?.message).toContain('github.com/acme/demo/pull/1');
  await expect(read('src/exporter.mjs')).rejects.toThrow();
  const branches = git('--git-dir', bare, 'branch', '--format=%(refname:short)').split('\n');
  expect(branches).toHaveLength(2);
  const calls = (await fs.readFile(path.join(base, 'tools', 'calls.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as string[]);
  const created = calls.filter((args) => args[1] === 'create');
  expect(created).toHaveLength(1);
  expect(created[0]).toContain('--base=main');
  // One question for the merge and one for the pull request; the blocked one asked nothing.
  expect(questions).toHaveLength(2);
}, 240_000);
