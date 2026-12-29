import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ToolExecutor } from '@wrongstack/core/execution';
import { DefaultPermissionPolicy } from '@wrongstack/core/security';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPackageOperationExecutor } from '../src/server/start-webui-remediation.js';

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'techstack-apply-'));
});
afterEach(() => rm(root, { recursive: true, force: true }));

/** Apply `lodash` once per answer, with the real permission policy and tool executor. */
async function apply(...answers: string[]) {
  return applyWith(undefined, ...answers);
}

/** An answer of `later` leaves the question open; the person's own answer is `late`. */
async function applyWith(brain: unknown, ...answers: string[]) {
  const install = vi.fn(async (_input: unknown) => 'status=passed');
  // The parts of `language_package` that decide about its approval.
  const tool = {
    name: 'language_package',
    description: '',
    inputSchema: { type: 'object' },
    permission: 'confirm',
    mutating: true,
    riskTier: 'destructive',
    subjectKey: 'operation',
    subjectFields: ['language', 'names', 'allowScripts'],
    capabilities: ['shell.restricted', 'fs.write', 'net.outbound', 'package.install'],
    execute: install,
  };
  const permissionPolicy = new DefaultPermissionPolicy({ trustFile: join(root, 'trust.json') });
  const toolExecutor = new ToolExecutor(
    { get: () => tool, list: () => [tool] } as never,
    {
      permissionPolicy,
      secretScrubber: { scrub: (text: string) => text },
      perIterationOutputCapBytes: 100_000,
    } as never,
  );
  let late = (_answer: string) => {};
  const asked = vi.fn();
  const ask = vi.fn((name: string, event: { resolve(answer: string): void }) => {
    if (name !== 'tool.confirm_needed') return;
    asked();
    const answer = answers[asked.mock.calls.length - 1] ?? 'no';
    if (answer === 'later') late = event.resolve;
    else event.resolve(answer);
  });
  const run = createPackageOperationExecutor({
    permissionPolicy,
    toolExecutor,
    brain: brain as never,
    context: {
      session: { id: 's' },
      projectRoot: root,
      cwd: root,
      meta: {},
      signal: new AbortController().signal,
    } as never,
    events: { listenerCount: () => 1, emit: ask } as never,
  });
  const results: string[] = [];
  for (const _ of answers)
    results.push(
      await run({
        ecosystem: 'npm',
        dependencyName: 'lodash',
        action: 'upgrade_minor',
        targetVersion: '4.18.1',
        workspaceId: 'w',
      } as never).then(
        ({ detail }) => detail,
        (error: Error) => `refused: ${error.message}`,
      ),
    );
  return { results, asked: asked.mock.calls.length, install, late: (a: string) => late(a) };
}

it('runs the upgrade a person said Yes to, and asks again for the next one', async () => {
  const { results, asked, install } = await apply('yes', 'yes');
  expect(results).toEqual(['status=passed', 'status=passed']);
  expect(asked).toBe(2);
  expect(install).toHaveBeenCalledTimes(2);
  expect(install.mock.calls[0]?.[0]).toMatchObject({ operation: 'add', names: ['lodash@4.18.1'] });
});

it('asks again when a person starts an upgrade they said No to before', async () => {
  const { results, asked, install } = await apply('no', 'yes');
  expect(results).toEqual(['refused: Package operation was denied', 'status=passed']);
  expect(asked).toBe(2);
  expect(install).toHaveBeenCalledTimes(1);
});

it('keeps "Always" for this exact upgrade and "Deny always"', async () => {
  const always = await apply('always-exact', 'no');
  expect(always.results).toEqual(['status=passed', 'status=passed']);
  expect(always.asked).toBe(1);
  await rm(join(root, 'trust.json'), { force: true });
  const denied = await apply('deny', 'yes');
  expect(denied.results.every((result) => result.startsWith('refused'))).toBe(true);
  expect(denied.asked).toBe(1);
  expect(denied.install).not.toHaveBeenCalled();
});

it.each([
  ['approves', async () => ({ type: 'answer', optionId: 'approve', text: 'ok' }), 1],
  ['rejects', async () => ({ type: 'answer', optionId: 'reject', text: 'no' }), 0],
  ['refuses', async () => ({ type: 'deny', reason: 'risky' }), 0],
  [
    'fails',
    async () => {
      throw new Error('no model');
    },
    0,
  ],
  ['is absent', undefined, 0],
] as const)(
  'installs after 120 s without an answer only if the Brain approves: %s',
  async (_name, decide, runs) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const done = applyWith(decide && { decide }, 'later');
      await vi.waitFor(() => expect(vi.getTimerCount()).toBeGreaterThan(0));
      await vi.advanceTimersByTimeAsync(119_000);
      await vi.advanceTimersByTimeAsync(2_000);
      const { results, install, late } = await done;
      expect(install).toHaveBeenCalledTimes(runs);
      expect(results[0]).toMatch(runs ? /^status=passed/ : /denied/);
      // The person answers a question that is already closed.
      late('yes');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(install).toHaveBeenCalledTimes(runs);
    } finally {
      vi.useRealTimers();
    }
  },
);
