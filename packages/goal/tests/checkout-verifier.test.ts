/**
 * The final check of a Goal runs the project's own tests. It used to stop at
 * typecheck and lint, so a Goal that broke the tests ended "completed".
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeProjectFixtureDirectory } from '../../core/tests/helpers/project-server-harness.js';
import { verifyGoalCheckout } from '../src/checkout-verifier.js';
import { failureExcerpt } from '../src/project-tests.js';
import { configureGoalPolicy, resetGoalPolicy } from '../src/verify-command.js';

const TIMEOUT = 60_000;
let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'goal-checkout-'));
  vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', '');
  vi.stubEnv('WRONGSTACK_GOAL_TEST_TIMEOUT_MS', '');
  vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', '');
});

afterEach(async () => {
  vi.unstubAllEnvs();
  resetGoalPolicy();
  await removeProjectFixtureDirectory(dir, { maxRetries: 10, retryDelay: 100 });
});

/** A package whose `test` script runs `source` with node. */
async function jsProject(source: string, scripts: Record<string, string> = {}): Promise<void> {
  await fs.writeFile(path.join(dir, 'check.cjs'), source);
  await fs.writeFile(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'demo', scripts: { test: 'node check.cjs', ...scripts } }),
  );
}

/** A tool on PATH that prints `output` and exits with `code`. */
async function stubTool(name: string, output: string, code: number): Promise<void> {
  const bin = path.join(dir, '.bin');
  await fs.mkdir(bin, { recursive: true });
  const script = path.join(bin, `${name}.cjs`);
  await fs.writeFile(
    script,
    `process.stdout.write(${JSON.stringify(output)}); process.exitCode = ${code};`,
  );
  if (process.platform === 'win32')
    await fs.writeFile(path.join(bin, `${name}.cmd`), `@"${process.execPath}" "${script}"\r\n`);
  else
    await fs.writeFile(
      path.join(bin, name),
      `#!/bin/sh\nexec "${process.execPath}" "${script}"\n`,
      { mode: 0o755 },
    );
  // Only the stubs (and cmd.exe): an installed toolchain must not answer.
  vi.stubEnv('PATH', bin);
}

const final = () => verifyGoalCheckout({ cwd: dir, projectRoot: dir, final: true });

describe('verifyGoalCheckout — final check with tests', () => {
  it(
    'passes when the tests pass, and leaves them out of a phase check',
    async () => {
      await jsProject("require('node:fs').appendFileSync('runs', 'x');");
      expect(await verifyGoalCheckout({ cwd: dir, projectRoot: dir })).toMatchObject({
        ok: true,
        skipped: true,
      });
      await expect(fs.readFile(path.join(dir, 'runs'), 'utf8')).rejects.toThrow();
      expect(await final()).toMatchObject({ ok: true, tests: 'passed' });
      expect(await fs.readFile(path.join(dir, 'runs'), 'utf8')).toBe('x');
    },
    TIMEOUT,
  );

  it(
    'fails with a short text that names the command and the failing test',
    async () => {
      await jsProject(
        "for (let i = 0; i < 3000; i++) console.log('ok case ' + i);\n" +
          "console.log('not ok 7 - adds numbers');\n" +
          "for (let i = 0; i < 300; i++) console.log('teardown ' + i);\nprocess.exitCode = 3;",
      );
      const verdict = await final();
      expect(verdict).toMatchObject({ ok: false, tests: 'failed' });
      expect(verdict.output).toMatch(/^Tests failed \(npm run test\): exit code \d+\n/);
      // The saved failure text keeps only the first 500 characters.
      expect(verdict.output?.slice(0, 500)).toContain('not ok 7 - adds numbers');
      expect(verdict.output?.length).toBeLessThan(2_200);
    },
    TIMEOUT,
  );

  it(
    'reports tests that did not finish as not run, and stops them',
    async () => {
      // Long enough for npm to start on a busy machine.
      vi.stubEnv('WRONGSTACK_GOAL_TEST_TIMEOUT_MS', '8000');
      await jsProject(
        "const fs = require('node:fs'); setInterval(() => fs.appendFileSync('beat', '.'), 50);",
      );
      const verdict = await final();
      expect(verdict).toMatchObject({ ok: true, skipped: true, tests: 'not_run' });
      expect(verdict.note).toContain('did not finish within 8 s');
      expect(verdict.note).toContain('WRONGSTACK_GOAL_TEST_CMD');
      const size = async () => (await fs.stat(path.join(dir, 'beat'))).size;
      const before = await size();
      await new Promise((resolve) => setTimeout(resolve, 400));
      expect(await size()).toBe(before);
    },
    TIMEOUT,
  );

  it(
    'ends running tests when the run is stopped',
    async () => {
      await jsProject("require('node:fs').writeFileSync('up', ''); setInterval(() => {}, 1000);");
      const stop = new AbortController();
      const running = verifyGoalCheckout({
        cwd: dir,
        projectRoot: dir,
        final: true,
        signal: stop.signal,
      });
      await vi.waitFor(() => fs.access(path.join(dir, 'up')), { timeout: 30_000, interval: 50 });
      stop.abort();
      expect(await running).toEqual({ ok: false, output: 'Verification was stopped.' });
    },
    TIMEOUT,
  );

  it.each([
    ['no test script', {}, 'no "test" script'],
    [
      'the npm placeholder',
      { test: 'echo "Error: no test specified" && exit 1' },
      'npm placeholder',
    ],
  ])(
    'keeps the verdict of the other checks with %s, and says so',
    async (_name, scripts, why) => {
      await fs.mkdir(path.join(dir, 'node_modules'));
      await fs.writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ scripts: { ...scripts, typecheck: 'node -e "0"' } }),
      );
      const verdict = await final();
      expect(verdict).toMatchObject({ ok: true, tests: 'not_run' });
      expect(verdict.skipped).toBeUndefined();
      expect(verdict.note).toContain(why);
    },
    60_000,
  );

  it(
    'reads "no test files" of a runner that prints it in colour',
    async () => {
      const bin = path.join(dir, 'node_modules', '.bin');
      await fs.mkdir(bin, { recursive: true });
      await fs.writeFile(
        path.join(bin, 'vitest.cjs'),
        "console.log('\\u001b[31mNo test files found, exiting with code 1\\u001b[39m'); process.exitCode = 1;",
      );
      await fs.writeFile(path.join(bin, 'vitest.cmd'), '@node "%~dp0vitest.cjs"\r\n');
      await fs.writeFile(
        path.join(bin, 'vitest'),
        '#!/bin/sh\nexec node "$(dirname "$0")/vitest.cjs"\n',
        {
          mode: 0o755,
        },
      );
      await fs.writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ scripts: { test: 'vitest run', typecheck: 'node -e "0"' } }),
      );
      const verdict = await final();
      expect(verdict).toMatchObject({ ok: true, tests: 'not_run' });
      expect(verdict.note).toContain('no tests were found');
    },
    TIMEOUT,
  );

  it('says which part did not run when the tests passed without node_modules', async () => {
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'node -e "0"' } }),
    );
    const verdict = await final();
    expect(verdict).toMatchObject({ ok: true, tests: 'passed' });
    expect(verdict.note).toBe(
      'The tests passed. Typecheck and lint did not run: node_modules not found',
    );
  });

  it('does not run tests of a project whose dependencies are not installed', async () => {
    await fs.writeFile(
      path.join(dir, 'package.json'),
      JSON.stringify({ scripts: { test: 'vitest run' }, devDependencies: { vitest: '*' } }),
    );
    const verdict = await final();
    expect(verdict).toMatchObject({ ok: true, skipped: true, tests: 'not_run' });
    expect(verdict.note).toContain('dependencies are not installed');
  });

  it.each([
    // manifest, tool, output, exit code, expected state, skipped
    ['Cargo.toml', 'cargo', 'running 2 tests\n..\n', 0, 'passed', undefined],
    ['Cargo.toml', 'cargo', 'running 0 tests\n', 0, 'not_run', undefined],
    ['go.mod', 'go', 'ok  \texample.com/a\t0.1s\n', 0, 'passed', undefined],
    ['go.mod', 'go', '?   \texample.com/a\t[no test files]\n', 0, 'not_run', undefined],
  ] as const)(
    '%s: reads "%s" output %j',
    async (manifest, tool, output, code, tests, skipped) => {
      await fs.writeFile(path.join(dir, manifest), '');
      await stubTool(tool, output, code);
      const verdict = await final();
      expect(verdict).toMatchObject({ ok: true, tests });
      expect(verdict.skipped).toBe(skipped);
    },
    60_000,
  );

  it(
    'runs pytest without ruff, and separates "no tests" from "failed"',
    async () => {
      await fs.writeFile(path.join(dir, 'pyproject.toml'), '');
      await stubTool('pytest', 'FAILED test_a.py::test_x - assert 1 == 2\n', 1);
      expect(await final()).toMatchObject({
        ok: false,
        tests: 'failed',
        output: expect.stringContaining('test_a.py::test_x'),
      });
      await stubTool('pytest', 'no tests ran in 0.01s\n', 5);
      expect(await final()).toMatchObject({ ok: true, tests: 'not_run' });
      await stubTool('pytest', '1 passed\n', 0);
      expect(await final()).toMatchObject({
        ok: true,
        tests: 'passed',
        note: expect.stringContaining('ruff'),
      });
    },
    TIMEOUT,
  );

  describe('in a checkout inside a workspace project', () => {
    let checkout: string;
    /** `lib` is installed as a link into the project, as npm, yarn and bun do. */
    beforeEach(async () => {
      checkout = path.join(dir, '.wrongstack', 'worktrees', 'goal-x');
      for (const root of [dir, checkout]) {
        await fs.mkdir(path.join(root, 'packages', 'lib'), { recursive: true });
        await fs.writeFile(
          path.join(root, 'packages', 'lib', 'package.json'),
          JSON.stringify({ name: 'lib', main: 'index.js' }),
        );
        await fs.writeFile(path.join(root, 'packages', 'lib', 'index.js'), 'module.exports = 1;');
        await fs.writeFile(
          path.join(root, 'test.cjs'),
          "process.exitCode = require('lib') === 1 ? 0 : 1;",
        );
        await fs.writeFile(
          path.join(root, 'package.json'),
          JSON.stringify({ workspaces: ['packages/*'], scripts: { test: 'node test.cjs' } }),
        );
      }
      await fs.mkdir(path.join(dir, 'node_modules'));
      await fs.symlink(
        path.join(dir, 'packages', 'lib'),
        path.join(dir, 'node_modules', 'lib'),
        'junction',
      );
      await fs.writeFile(path.join(checkout, '.git'), 'gitdir: fixture');
    });
    const check = () => verifyGoalCheckout({ cwd: checkout, projectRoot: dir, final: true });
    const lib = (file: string) => path.join(checkout, 'packages', 'lib', file);

    it(
      'tests the packages of the checkout and leaves no links behind',
      async () => {
        expect(await check()).toMatchObject({ ok: true, tests: 'passed' });
        await fs.writeFile(lib('index.js'), 'module.exports = 2;');
        expect(await check()).toMatchObject({ ok: false, tests: 'failed' });
        await expect(fs.lstat(path.join(checkout, 'node_modules'))).rejects.toThrow();
        await fs.access(path.join(dir, 'node_modules', 'lib', 'index.js'));
      },
      TIMEOUT,
    );

    it(
      'gives no verdict when the package was built in the project only',
      async () => {
        await fs.writeFile(lib('package.json'), JSON.stringify({ name: 'lib', main: 'dist.js' }));
        await fs.rm(lib('index.js')); // Node would fall back to it.
        await fs.writeFile(path.join(dir, 'packages', 'lib', 'dist.js'), 'module.exports = 1;');
        expect(await check()).toMatchObject({
          ok: true,
          skipped: true,
          tests: 'not_run',
          note: expect.stringContaining('not built in this checkout: lib'),
        });
      },
      TIMEOUT,
    );

    it(
      "runs the user's own test command without the links",
      async () => {
        await fs.writeFile(
          path.join(checkout, 'own.cjs'),
          "process.exitCode = require('node:fs').existsSync('node_modules') ? 1 : 0;",
        );
        vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', 'node own.cjs');
        configureGoalPolicy({ allow: ['node'] });
        expect(await check()).toMatchObject({ ok: true, tests: 'passed' });
      },
      TIMEOUT,
    );
  });

  // pnpm links the same way, but its layout cannot be mirrored: Node finds the
  // project's node_modules above, and a broken package read as "passed".
  it('does not count tests that would see workspace packages of the main checkout', async () => {
    const lib = path.join(dir, 'packages', 'lib');
    const checkout = path.join(dir, '.wrongstack', 'worktrees', 'goal-x');
    await fs.mkdir(lib, { recursive: true });
    await fs.mkdir(path.join(dir, 'node_modules'));
    await fs.writeFile(path.join(lib, 'index.js'), 'module.exports = 1;');
    await fs.symlink(lib, path.join(dir, 'node_modules', 'lib'), 'junction');
    await fs.cp(path.join(dir, 'packages'), path.join(checkout, 'packages'), { recursive: true });
    await fs.writeFile(path.join(checkout, '.git'), 'gitdir: fixture');
    await fs.writeFile(path.join(checkout, 'packages', 'lib', 'index.js'), 'module.exports = 2;');
    await fs.writeFile(
      path.join(checkout, 'test.cjs'),
      "process.exitCode = require('lib') === 1 ? 0 : 1;",
    );
    await fs.writeFile(
      path.join(checkout, 'package.json'),
      JSON.stringify({ scripts: { test: 'node test.cjs' } }),
    );
    await fs.writeFile(path.join(checkout, 'pnpm-workspace.yaml'), 'packages: [packages/*]');
    const inCheckout = () => verifyGoalCheckout({ cwd: checkout, projectRoot: dir, final: true });
    expect(await inCheckout()).toMatchObject({
      ok: true,
      skipped: true,
      tests: 'not_run',
      note: expect.stringContaining('workspace packages'),
    });
    // Checks that did run there say what they may have seen, also in a phase.
    const manifest = path.join(checkout, 'package.json');
    const { scripts, ...rest } = JSON.parse(await fs.readFile(manifest, 'utf8'));
    await fs.writeFile(
      manifest,
      JSON.stringify({ ...rest, scripts: { ...scripts, typecheck: 'node -e "0"' } }),
    );
    expect(await verifyGoalCheckout({ cwd: checkout, projectRoot: dir })).toMatchObject({
      ok: true,
      note: expect.stringContaining('main checkout'),
    });
    // With its own install the checkout tests its own package.
    await fs.mkdir(path.join(checkout, 'node_modules'));
    await fs.symlink(
      path.join(checkout, 'packages', 'lib'),
      path.join(checkout, 'node_modules', 'lib'),
      'junction',
    );
    expect(await inCheckout()).toMatchObject({ ok: false, tests: 'failed' });
  }, 60_000);

  // pnpm's own pnpm.cmd: `%~dp0` without npm's `CALL :label` is the working
  // directory when `call` starts the file by a quoted bare name.
  it.runIf(process.platform === 'win32')(
    'starts a shim that finds itself by %~dp0',
    async () => {
      const bin = path.join(dir, 'bin dir');
      await fs.mkdir(bin);
      await fs.writeFile(
        path.join(bin, 'tool.cjs'),
        "require('node:fs').writeFileSync('ran', '');",
      );
      await fs.writeFile(
        path.join(bin, 'pnpm.cmd'),
        `@"${process.execPath}" "%~dp0\\tool.cjs" %*\r\n`,
      );
      await fs.writeFile(path.join(dir, 'pnpm-lock.yaml'), '');
      await fs.writeFile(
        path.join(dir, 'package.json'),
        JSON.stringify({ scripts: { test: 'anything' } }),
      );
      vi.stubEnv('PATH', bin);
      expect(await final()).toMatchObject({ ok: true, tests: 'passed' });
      await fs.access(path.join(dir, 'ran'));
    },
    60_000,
  );

  it('honours tools.exec.deny and a missing tool, and says which', async () => {
    await fs.writeFile(path.join(dir, 'go.mod'), '');
    await stubTool('go', 'ok  \tx\t0.1s\n', 0);
    configureGoalPolicy({ deny: ['go'] });
    expect(await final()).toMatchObject({
      ok: true,
      skipped: true,
      tests: 'not_run',
      note: expect.stringContaining('tools.exec.deny'),
    });
    await fs.rm(path.join(dir, 'go.mod'));
    await fs.writeFile(path.join(dir, 'pyproject.toml'), '');
    expect(await final()).toMatchObject({
      ok: true,
      skipped: true,
      note: expect.stringContaining('pytest was not found'),
    });
  }, 60_000);
});

describe('verifyGoalCheckout — WRONGSTACK_GOAL_VERIFY_CMD', () => {
  const node = process.versions.bun ? 'bun' : 'node';

  it(
    'replaces the checks, behind the command gate',
    async () => {
      await jsProject('process.exitCode = 1;');
      await fs.writeFile(path.join(dir, 'pass.cjs'), '');
      vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', `${node} pass.cjs`);
      configureGoalPolicy({ allow: [node] });
      expect(await final()).toEqual({ ok: true });
      vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', 'curl example.invalid');
      expect(await final()).toMatchObject({
        ok: false,
        output: expect.stringContaining('safe-commands allowlist'),
      });
    },
    TIMEOUT,
  );

  it(
    'is not run at the end, but fails a phase, when it takes too long',
    async () => {
      await fs.writeFile(path.join(dir, 'hang.cjs'), 'setInterval(() => {}, 1000);');
      vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', `${node} hang.cjs`);
      vi.stubEnv('WRONGSTACK_GOAL_TEST_TIMEOUT_MS', '1500');
      configureGoalPolicy({ allow: [node] });
      expect(await final()).toMatchObject({
        ok: true,
        skipped: true,
        note: expect.stringContaining('did not finish within 1.5 s'),
      });
      expect(await verifyGoalCheckout({ cwd: dir, projectRoot: dir })).toEqual({
        ok: false,
        output: `[verify] ${node} hang.cjs did not finish within 1.5 s`,
      });
    },
    TIMEOUT,
  );
});

it('shortens the failure of a custom command at the end, and keeps it whole for a repair', async () => {
  const node = process.versions.bun ? 'bun' : 'node';
  await fs.writeFile(
    path.join(dir, 'long.cjs'),
    "console.log('line\\n'.repeat(5000) + 'FAIL adds numbers'); process.exitCode = 2;",
  );
  vi.stubEnv('WRONGSTACK_GOAL_VERIFY_CMD', `${node} long.cjs`);
  configureGoalPolicy({ allow: [node] });
  const last = await final();
  expect(last.output).toMatch(/^\[verify\] exited 2\nFAIL adds numbers/);
  expect(last.output?.length).toBeLessThan(500);
  const phase = await verifyGoalCheckout({ cwd: dir, projectRoot: dir });
  expect(phase.output?.length).toBeGreaterThan(20_000);
}, 60_000);

describe('verifyGoalCheckout — WRONGSTACK_GOAL_TEST_CMD', () => {
  const node = process.versions.bun ? 'bun' : 'node';

  it('replaces only the tests of the final check, behind the same gate and limit', async () => {
    await fs.mkdir(path.join(dir, 'node_modules'));
    await jsProject('process.exitCode = 1;', { typecheck: 'node types.cjs' });
    await fs.writeFile(
      path.join(dir, 'types.cjs'),
      "require('node:fs').appendFileSync('typed', 'x');",
    );
    await fs.writeFile(
      path.join(dir, 'quick.cjs'),
      "require('node:fs').writeFileSync('quick', '');",
    );
    vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', 'curl example.invalid');
    // Not on the allowlist: the check could not start, which no repair can change.
    expect(await final()).toMatchObject({ ok: false, blocked: true, tests: 'not_run' });
    vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', `${node} quick.cjs`);
    configureGoalPolicy({ allow: [node] });
    expect(await verifyGoalCheckout({ cwd: dir, projectRoot: dir })).toEqual({ ok: true });
    await expect(fs.access(path.join(dir, 'quick'))).rejects.toThrow();
    expect(await final()).toEqual({ ok: true, tests: 'passed' });
    await fs.access(path.join(dir, 'quick'));
    expect(await fs.readFile(path.join(dir, 'typed'), 'utf8')).toBe('xxx');

    vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', `${node} check.cjs`);
    expect(await final()).toMatchObject({ ok: false, tests: 'failed' });
    await fs.writeFile(path.join(dir, 'hang.cjs'), 'setInterval(() => {}, 1000);');
    vi.stubEnv('WRONGSTACK_GOAL_TEST_CMD', `${node} hang.cjs`);
    vi.stubEnv('WRONGSTACK_GOAL_TEST_TIMEOUT_MS', '1500');
    expect(await final()).toMatchObject({ ok: true, skipped: true, tests: 'not_run' });
  }, 60_000);
});

describe('failureExcerpt', () => {
  it('drops colours and package-manager noise, and keeps the end when nothing is marked', () => {
    expect(
      failureExcerpt(
        '> demo@1.0.0 test\n> node t.cjs\n\u001b[31m3 of 9 wrong\u001b[0m\n\nnpm error code 1\nELIFECYCLE Test failed.\n',
      ),
    ).toBe('3 of 9 wrong');
  });

  it('never ends on half of a surrogate pair', () => {
    expect(failureExcerpt(`x${'🚀'.repeat(3_000)}`)).toMatch(/🚀…$/u);
  });
});
