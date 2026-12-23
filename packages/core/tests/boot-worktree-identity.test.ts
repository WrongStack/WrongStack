import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { bootConfig } from '../src/boot.js';
import {
  createProjectId,
  projectIdentityPath,
  readProjectIdentitySync,
  rekeyProjectIdentity,
} from '../src/utils/project-identity.js';
import { activateProjectStateGuard } from '../src/utils/project-state-guard.js';
import { resolveWstackPaths } from '../src/utils/wstack-paths.js';

let dir: string;
let main: string;
let worktree: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync(
    'git',
    [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.invalid',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { cwd, timeout: 10_000, stdio: 'pipe' },
  );
const boot = (cwd: string) => bootConfig({ flags: { cwd }, skipIdentityValidation: true });
const fileId = (root: string) => readProjectIdentitySync(root)?.projectId;
const metaPath = () => resolveWstackPaths({ projectRoot: main }).projectMeta;
const recordedId = () => JSON.parse(fs.readFileSync(metaPath(), 'utf8')).projectId;
const writeId = (root: string, projectId: string) => {
  fs.mkdirSync(path.dirname(projectIdentityPath(root)), { recursive: true });
  fs.writeFileSync(projectIdentityPath(root), JSON.stringify({ version: 1, projectId }));
};

beforeEach(() => {
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(tmpdir(), 'ws-worktree-id-')));
  main = path.join(dir, 'main');
  worktree = path.join(dir, 'linked');
  fs.mkdirSync(main);
  vi.stubEnv('WRONGSTACK_HOME', path.join(dir, 'home'));
  git(main, 'init', '-q');
  git(main, 'commit', '-q', '--allow-empty', '-m', 'first');
  git(main, 'worktree', 'add', '-q', worktree);
});

afterEach(async () => {
  for (const root of [main, worktree]) (await activateProjectStateGuard(root)).close();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
});

it.each(['main', 'worktree'])(
  'gives both checkouts one ID when the %s starts first',
  async (first) => {
    const [a, b] = first === 'main' ? [main, worktree] : [worktree, main];
    await boot(a);
    const id = fileId(a);
    expect(id).toBeDefined();
    await boot(b);
    await boot(a);
    await boot(b);
    expect([fileId(a), fileId(b), recordedId()]).toEqual([id, id, id]);
  },
);

it('restores the same ID when project.json was removed', async () => {
  await boot(main);
  const id = fileId(main);
  fs.unlinkSync(projectIdentityPath(main));
  await boot(main);
  expect(fileId(main)).toBe(id);
});

it('starts after a rekey', async () => {
  await boot(main);
  const { identity } = await rekeyProjectIdentity(main);
  await boot(main);
  expect([fileId(main), recordedId()]).toEqual([identity.projectId, identity.projectId]);
});

it('does not let a rekeyed worktree change the ID of the shared state', async () => {
  await boot(main);
  await boot(worktree);
  const id = fileId(main);
  await rekeyProjectIdentity(worktree);
  await boot(worktree);
  await boot(main);
  expect([fileId(main), recordedId()]).toEqual([id, id]);
});

it('repairs a record that an older release took from the worktree', async () => {
  await boot(main);
  const id = fileId(main);
  const other = createProjectId();
  writeId(worktree, other);
  fs.writeFileSync(metaPath(), JSON.stringify({ root: main, projectId: other }));
  await boot(worktree);
  expect(recordedId()).toBe(id);
  await boot(main);
});

it('starts the main checkout when an older release recorded the ID of a worktree', async () => {
  await boot(main);
  const id = fileId(main);
  const other = createProjectId();
  writeId(worktree, other);
  fs.writeFileSync(metaPath(), JSON.stringify({ root: main, projectId: other }));
  await boot(main);
  expect([fileId(main), recordedId()]).toEqual([id, id]);
});

it('starts the main checkout after the worktree with the recorded ID is gone', async () => {
  await boot(main);
  const id = fileId(main);
  const other = createProjectId();
  // What releases up to 1.8.21 wrote: no `idFromMain`.
  fs.writeFileSync(metaPath(), JSON.stringify({ root: main, projectId: other }));
  git(main, 'worktree', 'remove', '--force', worktree);
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await boot(main);
  const told = stderr.mock.calls.map(([text]) => String(text)).join('');
  stderr.mockRestore();
  expect([fileId(main), recordedId()]).toEqual([id, id]);
  expect(told).toContain(other);
  expect(told).toContain(id);
});

it('takes a committed ID that reaches the main checkout after a worktree started', async () => {
  await boot(worktree);
  const committed = createProjectId();
  writeId(main, committed);
  await boot(main);
  await boot(worktree);
  expect([fileId(main), recordedId()]).toEqual([committed, committed]);
});

it('stops on two different IDs, keeps the record and names the way out', async () => {
  await boot(main);
  const recorded = recordedId();
  const other = createProjectId();
  writeId(main, other);
  const error = await boot(main).catch((e: Error) => e);
  expect(error).toBeInstanceOf(Error);
  for (const part of [recorded, other, metaPath(), projectIdentityPath(main)])
    expect((error as Error).message).toContain(part);
  expect(recordedId()).toBe(recorded);
  // The way out that the message offers.
  fs.unlinkSync(projectIdentityPath(main));
  await boot(main);
  expect(fileId(main)).toBe(recorded);
});

it('moves old home data into the main checkout when the worktree starts first', async () => {
  await boot(main);
  const paths = resolveWstackPaths({ projectRoot: main });
  fs.writeFileSync(paths.projectMemory, 'legacy');
  const { wpaths } = await boot(worktree);
  expect(wpaths.projectMemory).toBe(path.join(main, '.wrongstack', 'state', 'memory.md'));
  expect(fs.readFileSync(wpaths.projectMemory, 'utf8')).toBe('legacy');
});
