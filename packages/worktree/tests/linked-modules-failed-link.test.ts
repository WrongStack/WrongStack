import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const gate = vi.hoisted(() => {
  const deferred = () => {
    let open!: () => void;
    const wait = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { wait, open };
  };
  return {
    slowStarted: deferred(),
    slowMayGoOn: deferred(),
    refused: deferred(),
    slowLinked: deferred(),
  };
});

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>();
  return {
    ...real,
    realpath: async (file: string) => {
      if (path.basename(file) === 'slow') {
        gate.slowStarted.open();
        await gate.slowMayGoOn.wait;
      }
      return real.realpath(file);
    },
    symlink: async (target: string, at: string, type?: 'dir' | 'junction') => {
      if (path.basename(at) === 'bad') {
        await gate.slowStarted.wait;
        gate.refused.open();
        throw new Error('EPERM: refused');
      }
      await real.symlink(target, at, type);
      if (path.basename(at) === 'slow') gate.slowLinked.open();
    },
  };
});

const { linkWorkspaceModules } = await import('../src/linked-modules.js');

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'linked-failed-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

it('leaves no link into the project when one link fails while another is being made', async () => {
  const project = path.join(root, 'project');
  const checkout = path.join(root, 'checkout');
  for (const dir of ['node_modules/bad', 'node_modules/slow'])
    fs.mkdirSync(path.join(project, dir), { recursive: true });
  fs.mkdirSync(checkout);
  for (const dir of [project, checkout])
    fs.writeFileSync(path.join(dir, 'package.json'), '{"workspaces":["packages/*"]}');

  const run = linkWorkspaceModules(checkout, project);
  const failure = expect(run).rejects.toThrow('EPERM: refused');
  await gate.refused.wait;
  // Time for an answer that comes too early; a correct one waits for the gate.
  const early = await Promise.race([
    run.catch(() => 'answered'),
    new Promise((resolve) => setTimeout(resolve, 500, 'waiting')),
  ]);
  gate.slowMayGoOn.open();
  await gate.slowLinked.wait;
  await failure;
  expect(fs.existsSync(path.join(checkout, 'node_modules'))).toBe(false);
  expect(early).toBe('waiting');
});
