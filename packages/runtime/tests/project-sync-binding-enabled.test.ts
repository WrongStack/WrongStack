import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readProjectSyncBinding, readProjectSyncRunnerStatus } from '../src/project-sync-runner.js';

/**
 * F1 regression: `loadTrustedBinding` must honour the binding's `enabled` gate.
 *
 * The settings readers (`readProjectSyncBinding`) and the runner-status reader
 * (`readProjectSyncRunnerStatus`, via `readAutoStartBinding`) read the SAME
 * binding file. `readAutoStartBinding` requires `enabled === true`; the trusted
 * binding loader's own guard also tests `enabled !== true`, but its inner
 * re-check only re-validates `root`, so a disabled binding whose root matches
 * slips through. That makes the status endpoint report one disabled binding as
 * `autoStart: true` (binding summary) and `autoStart: false` (runner) at once.
 */

const tempRoots: string[] = [];
const savedExchange = process.env['WRONGSTACK_EXCHANGE'];

afterEach(async () => {
  if (savedExchange === undefined) delete process.env['WRONGSTACK_EXCHANGE'];
  else process.env['WRONGSTACK_EXCHANGE'] = savedExchange;
  for (const root of tempRoots.splice(0)) {
    await fs.rm(root, { recursive: true, force: true });
  }
});

async function bindingFor(binding: Record<string, unknown>): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sync-binding-enabled-'));
  tempRoots.push(root);
  const bindingPath = path.join(root, 'exchange-binding.json');
  await fs.writeFile(bindingPath, JSON.stringify(binding), 'utf8');
  process.env['WRONGSTACK_EXCHANGE'] = bindingPath;
  return root;
}

describe('project sync binding enabled gate', () => {
  it('CONTROL: an enabled binding is bound and agrees with the runner autoStart', async () => {
    const root = await bindingFor({ enabled: true, autoStart: true, root: '' });
    // Rewrite with the real root now that mkdtemp has produced it.
    await fs.writeFile(
      path.join(root, 'exchange-binding.json'),
      JSON.stringify({ enabled: true, autoStart: true, root }),
      'utf8',
    );
    const binding = await readProjectSyncBinding(root);
    const runner = await readProjectSyncRunnerStatus(root);
    expect(binding.bound).toBe(true);
    expect(binding.autoStart).toBe(true);
    expect(runner?.autoStart).toBe(true);
    expect(binding.autoStart).toBe(runner?.autoStart);
    console.log('CONTROL OK');
  });

  it('a disabled binding is not reported as an active bound binding', async () => {
    const root = await bindingFor({ enabled: false, autoStart: true, root: '' });
    await fs.writeFile(
      path.join(root, 'exchange-binding.json'),
      JSON.stringify({ enabled: false, autoStart: true, root }),
      'utf8',
    );
    const binding = await readProjectSyncBinding(root);
    const runner = await readProjectSyncRunnerStatus(root);
    // The runner reader honours enabled:false: readAutoStartBinding is false and,
    // with no runner-status file, it reports nothing (undefined) — not auto-starting.
    expect(runner).toBeUndefined();
    // The trusted-binding reader must agree: a disabled binding is not active.
    expect(binding.bound).toBe(false);
    expect(binding.autoStart).toBe(false);
    expect(binding.autoStart).toBe(runner?.autoStart ?? false);
  });

  it('a disabled binding with autoStart:false is likewise not bound', async () => {
    const root = await bindingFor({ enabled: false, autoStart: false, root: '' });
    await fs.writeFile(
      path.join(root, 'exchange-binding.json'),
      JSON.stringify({ enabled: false, autoStart: false, root }),
      'utf8',
    );
    const binding = await readProjectSyncBinding(root);
    expect(binding.bound).toBe(false);
    expect(binding.autoStart).toBe(false);
  });

  it('an enabled binding whose root does not match is still rejected', async () => {
    const root = await bindingFor({ enabled: true, autoStart: true, root: '' });
    await fs.writeFile(
      path.join(root, 'exchange-binding.json'),
      JSON.stringify({ enabled: true, autoStart: true, root: path.join(root, 'elsewhere') }),
      'utf8',
    );
    const binding = await readProjectSyncBinding(root);
    expect(binding.bound).toBe(false);
  });
});
