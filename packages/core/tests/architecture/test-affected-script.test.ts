import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';

const repoScripts = new URL('../../../../scripts/', import.meta.url);
const vitest = join(
  dirname(createRequire(import.meta.url).resolve('vitest/package.json')),
  'vitest.mjs',
);

it('runs a newly added test when all cached tests remain green and unchanged', () => {
  const root = mkdtempSync(join(tmpdir(), 'wrongstack-test-affected-'));
  try {
    mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
    // Run the real CLI and reporter with a fixture-local config and cache.
    for (const script of [
      'test-affected.mjs',
      'vitest-affected-recorder.mjs',
      'lib/affected-cache.mjs',
    ]) {
      copyFileSync(new URL(script, repoScripts), join(root, 'scripts', script));
    }
    writeFileSync(
      join(root, 'package.json'),
      JSON.stringify({
        type: 'module',
        scripts: { vitest: `bun "${vitest.replaceAll('\\', '/')}"` },
      }),
    );
    writeFileSync(
      join(root, 'vitest.config.ts'),
      'export default { test: { globals: true, maxWorkers: 1 } };',
    );
    writeFileSync(
      join(root, 'cached.test.ts'),
      "it('cached control', () => { console.log('cached-control-ran'); expect(true).toBe(true); });",
    );
    const run = () => {
      const result = spawnSync(
        process.versions['bun'] ? process.execPath : 'bun',
        ['scripts/test-affected.mjs'],
        {
          cwd: root,
          encoding: 'utf8',
          timeout: 15_000,
          env: { ...process.env, FORCE_COLOR: '0' },
        },
      );
      if (result.error) throw result.error;
      return { status: result.status, output: result.stdout + result.stderr };
    };

    const cold = run();
    expect(cold.status, cold.output).toBe(0);
    expect(cold.output).toContain('cached-control-ran');

    const warm = run();
    expect(warm.status, warm.output).toBe(0);
    expect(warm.output).toContain('0 known file(s) affected');
    expect(warm.output).not.toContain('cached-control-ran');

    writeFileSync(join(root, 'new.test.ts'), "it('new fixture failure', () => expect(1).toBe(2));");
    const added = run();
    expect(added.status, added.output).toBe(1);
    expect(added.output).toContain('new fixture failure');
    expect(added.output).not.toContain('cached-control-ran');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 50_000);
