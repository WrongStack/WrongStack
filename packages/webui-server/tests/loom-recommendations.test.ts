import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createLoomAgentTools } from '../src/server/loom-agent-tools.js';

let root: string;
let projectRoot: string;
const tools = createLoomAgentTools();
const signal = new AbortController().signal;
const requestUserInput = vi.fn(async () => undefined);

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'loom-advice-'));
  projectRoot = path.join(root, 'test project ü');
  mkdirSync(projectRoot);
  vi.stubEnv('WRONGSTACK_HOME', path.join(root, 'home'));
  vi.stubEnv('WRONGSTACK_LOOM_NODE', undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});
function call(name: string, input: Record<string, unknown>) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) throw new Error(`Missing ${name}`);
  return tool.execute(
    input,
    { projectRoot, agentId: 'leader', session: { id: 'advice' }, requestUserInput },
    { signal },
  );
}
async function guidance(task: string) {
  const coach = tools.find((t) => t.name === 'loom_search')?.turnGuidance;
  if (!coach) throw new Error('Missing Loom guidance');
  return (await coach.create({ task, projectRoot, signal })).initialNote;
}

it.each([
  ['Fix the failing tests in the parser', 'make-it-pass'],
  ['Investigate intermittent test failures in CI', 'flaky-test-hunt'],
  ['Refactor the parser without changing behavior', 'safe-refactor'],
  ['Add missing tests for the cache', 'test-gap'],
  ['Draft release notes for this version', 'release-notes'],
  ['Implement the signup form, then review it', 'implement-review'],
  ['Review this pull request for correctness', 'review-one'],
  ['Review this PR before merging', 'review-gate'],
  ['Upgrade the dependency and run tests', 'dependency-upgrade'],
  ['Refresh the docs for the changes on this branch', 'docs-refresh'],
])('gives the same explained suggestion in guidance and search: %s', async (query, id) => {
  const ref = `bundled:${id}`;
  expect(await guidance(query)).toContain(ref);
  expect(await call('loom_search', { query, limit: 1 })).toMatchObject({
    matches: [{ ref, reason: expect.any(String) }],
  });
  expect(await call('loom_inspect', { ref })).toMatchObject({ ref, ready: true });
  expect(requestUserInput).not.toHaveBeenCalled();
});

it('stays quiet on small tasks, questions, opt-outs and nested runs', async () => {
  for (const task of [
    'Rename a label',
    'What is a flaky test?',
    'Explain how to fix failing tests',
    'Fix the failing tests without Loom',
    'Do not refactor this module',
    'Review the spelling of this word',
  ]) {
    expect(await guidance(task)).toBeNull();
  }
  vi.stubEnv('WRONGSTACK_LOOM_NODE', 'test/child.1');
  expect(await guidance('Fix failing tests')).toBeNull();
});

it('keeps project text out of automatic guidance and qualified lookups exact', async () => {
  const dir = path.join(projectRoot, '.wrongstack', 'loom', 'pipelines');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'make-it-pass.loom.yaml'),
    'loom: 1\nid: make-it-pass\ntitle: UNREVIEWED-TEXT\nnodes:\n  task: {type: check, run: "echo example"}\n',
  );
  const note = await guidance('Fix failing tests');
  expect(note).toContain('bundled:make-it-pass');
  expect(note).not.toContain('UNREVIEWED-TEXT');
  expect(await call('loom_search', { query: 'project:make-it-pass', limit: 1 })).toMatchObject({
    matches: [{ ref: 'project:make-it-pass' }],
  });
});

it('suggests actual project scripts without executing them or replacing the pipeline default', async () => {
  writeFileSync(
    path.join(projectRoot, 'package.json'),
    JSON.stringify({
      packageManager: 'bun@1.4.5',
      scripts: {
        test: 'echo PRIVATE-BODY > ran.txt',
        lint: 'lint',
        typecheck: 'tsc',
        deploy: 'deploy',
      },
    }),
  );
  const review = await call('loom_inspect', { ref: 'bundled:implement-review' });
  expect(review).toMatchObject({
    inputs: { checks: { default: 'git status --short' } },
    verification: {
      input: 'checks',
      warning: expect.stringContaining('does not test'),
      choices: expect.arrayContaining([
        { command: 'bun run test', source: 'package.json' },
        { command: 'bun run typecheck', source: 'package.json' },
        { command: 'bun run lint', source: 'package.json' },
      ]),
    },
  });
  expect(JSON.stringify(review)).not.toMatch(/PRIVATE-BODY|deploy/);
  expect(existsSync(path.join(projectRoot, 'ran.txt'))).toBe(false);
  expect(await call('loom_inspect', { ref: 'bundled:review-one' })).not.toHaveProperty(
    'verification',
  );
});

it('does not invent a test command from a placeholder, nested package or ambiguous lockfiles', async () => {
  const file = path.join(projectRoot, 'package.json');
  const inspect = () => call('loom_inspect', { ref: 'bundled:make-it-pass' });
  mkdirSync(path.join(projectRoot, 'nested'));
  writeFileSync(
    path.join(projectRoot, 'nested', 'package.json'),
    JSON.stringify({ scripts: { test: 'vitest' } }),
  );
  writeFileSync(file, JSON.stringify({ scripts: { test: 'echo no test specified' } }));
  expect(await inspect()).toMatchObject({ verification: { choices: [] } });
  writeFileSync(file, JSON.stringify({ scripts: { test: 'vitest' } }));
  writeFileSync(path.join(projectRoot, 'yarn.lock'), '');
  writeFileSync(path.join(projectRoot, 'pnpm-lock.yaml'), '');
  expect(await inspect()).toMatchObject({ verification: { choices: [] } });
});

it('uses a non-Node project manifest for a root test command', async () => {
  writeFileSync(path.join(projectRoot, 'go.mod'), 'module example.org/demo\n');
  expect(await call('loom_inspect', { ref: 'bundled:flaky-test-hunt' })).toMatchObject({
    verification: {
      input: 'command',
      choices: expect.arrayContaining([expect.objectContaining({ command: 'go test ./...' })]),
    },
  });
});
