import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { TaskNode, TaskResult } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeCommandVerifier } from '../src/verify-task.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdd-env-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** Runs a verification command that writes down the variables it was given. */
async function environmentOf(cwd: string) {
  fs.mkdirSync(cwd, { recursive: true });
  const script = path.join(dir, 'show.cjs');
  fs.writeFileSync(
    script,
    "require('node:fs').writeFileSync('env.json', JSON.stringify(process.env));",
  );
  const verdict = await makeCommandVerifier()({
    task: {
      metadata: { verificationCommand: `node "${script.replaceAll('\\', '/')}"` },
    } as never as TaskNode,
    result: {} as TaskResult,
    cwd,
  });
  expect(verdict).toEqual({ ok: true });
  return JSON.parse(fs.readFileSync(path.join(cwd, 'env.json'), 'utf8')) as NodeJS.ProcessEnv;
}

it('does not hand the credentials of the user to a verification command', async () => {
  vi.stubEnv('FIXTURE_API_KEY', 'secret-value');
  vi.stubEnv('NODE_FIXTURE', 'kept');
  const env = await environmentOf(path.join(dir, 'project'));
  expect(env['NODE_FIXTURE']).toBe('kept');
  expect(env['FIXTURE_API_KEY']).toBeUndefined();
});

it('lets git in a task worktree find that worktree, not the repository of the caller', async () => {
  vi.stubEnv('GIT_DIR', path.join(dir, 'elsewhere'));
  const env = await environmentOf(path.join(dir, '.wrongstack', 'worktrees', 'task'));
  expect(env['GIT_DIR']).toBeUndefined();
});
