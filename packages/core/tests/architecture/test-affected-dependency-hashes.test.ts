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

it('reruns a cached sibling after a filtered run updates their shared dependency hash', () => {
  const root = mkdtempSync(join(tmpdir(), 'wrongstack-affected-hashes-'));
  try {
    mkdirSync(join(root, 'scripts', 'lib'), { recursive: true });
    for (const script of [
      'test-affected.mjs',
      'vitest-affected-recorder.mjs',
      'lib/affected-cache.mjs',
    ]) {
      copyFileSync(new URL(script, repoScripts), join(root, 'scripts', script));
    }
    function write(file: string, value: string) {
      writeFileSync(join(root, file), value);
    }
    write(
      'package.json',
      JSON.stringify({
        type: 'module',
        scripts: { vitest: `bun "${vitest.replaceAll('\\', '/')}"` },
      }),
    );
    write('vitest.config.ts', 'export default { test: { globals: true, maxWorkers: 1 } };');
    write('shared.ts', 'export const value = 1;');
    write(
      'a.test.ts',
      "import {value} from './shared'; it('a', () => { console.log('a-ran'); expect(value).toBeGreaterThan(0); });",
    );
    write(
      'b.test.ts',
      "import {value} from './shared'; it('b fixture assertion', () => { console.log('b-ran'); expect(value).toBe(1); });",
    );
    write(
      'control.test.ts',
      "it('unrelated', () => { console.log('unrelated-ran'); expect(true).toBe(true); });",
    );
    const run = (...args: string[]) => {
      const result = spawnSync(
        process.versions['bun'] ? process.execPath : 'bun',
        ['scripts/test-affected.mjs', ...args],
        { cwd: root, encoding: 'utf8', timeout: 10_000, env: { ...process.env, FORCE_COLOR: '0' } },
      );
      if (result.error) throw result.error;
      return { status: result.status, output: result.stdout + result.stderr };
    };
    const cold = run();
    expect(cold.status, cold.output).toBe(0);
    expect(cold.output).toContain('b-ran');
    expect(cold.output).toContain('unrelated-ran');
    write('shared.ts', 'export const value = 2;');
    const filtered = run('a.test.ts');
    expect(filtered.status, filtered.output).toBe(0);
    expect(filtered.output).toContain('a-ran');
    expect(filtered.output).not.toContain('b-ran');
    const next = run();
    expect(next.status, `A stale sibling must run and report its failure: ${next.output}`).toBe(1);
    expect(next.output).toContain('b-ran');
    expect(next.output).toContain('b fixture assertion');
    expect(next.output).not.toContain('a-ran');
    expect(next.output).not.toContain('unrelated-ran');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}, 35_000);
