import { type ChildProcess, execFile } from 'node:child_process';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { buildChildEnv, buildWin32CmdShimInvocation, toErrorMessage } from '@wrongstack/core/utils';
import { treeKill } from '@wrongstack/core/utils/tree-kill';

export interface GoalProjectVerifierOptions {
  cwd: string;
  projectRoot?: string | undefined;
  steps?: readonly string[] | undefined;
  timeoutMs?: number | undefined;
  /** Ends a running step when the run is stopped. */
  signal?: AbortSignal | undefined;
}

export interface GoalProjectVerificationResult {
  ok: boolean;
  output?: string | undefined;
  skipped?: boolean | undefined;
}

const PACKAGE_MANAGERS = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['package-lock.json', 'npm'],
] as const;

export async function exists(filePath: string): Promise<boolean> {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function detectPackageManager(targetDir: string, root: string): Promise<string> {
  // A verification checkout can have a different lockfile from the host project.
  for (const dir of new Set([targetDir, root])) {
    for (const [lockfile, manager] of PACKAGE_MANAGERS) {
      if (await exists(path.join(dir, lockfile))) return manager;
    }
  }
  return 'npm';
}

/**
 * The manifest's string scripts. Only a MISSING package.json means "nothing to
 * verify"; any other read or parse failure throws — npm cannot run a script
 * from it either, and treating it as "no scripts" returned skipped, which the
 * Goal hosts count as a pass.
 */
export async function readScripts(cwd: string): Promise<Record<string, string>> {
  let raw: string;
  try {
    raw = await fsp.readFile(path.join(cwd, 'package.json'), 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw err;
  }
  // A leading UTF-8 BOM (npm runs such a manifest) must not read as "no scripts".
  const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw) as {
    scripts?: unknown;
  } | null;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('package.json is not a JSON object');
  }
  if (!parsed.scripts || typeof parsed.scripts !== 'object' || Array.isArray(parsed.scripts)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(parsed.scripts).filter((entry): entry is [string, string] => {
      return typeof entry[1] === 'string';
    }),
  );
}

/**
 * execFile's own `timeout` kills only the direct child — through the cmd.exe
 * shim that is cmd.exe, and the hung script kept running. Kill the tree, and
 * stop waiting on pipes a surviving descendant may still hold.
 */
function limitChild(
  child: ChildProcess,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): () => void {
  const kill = (): void => {
    treeKill(child);
    child.stdout?.destroy();
    child.stderr?.destroy();
  };
  const timer = setTimeout(() => {
    kill();
  }, timeoutMs);
  signal?.addEventListener('abort', kill, { once: true });
  if (signal?.aborted) kill();
  return () => {
    clearTimeout(timer);
    signal?.removeEventListener('abort', kill);
  };
}

async function runStep(
  manager: string,
  step: string,
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<{ ok: boolean; output: string }> {
  const args = ['run', step];
  // Not found: the shim's own message says so, and the step fails.
  const invocation =
    (await commandInvocation(manager, args)) ?? buildWin32CmdShimInvocation(manager, args);
  return new Promise((resolve) => {
    let settled = false;
    let release: (() => void) | undefined;
    const child = execFile(
      invocation.command,
      invocation.args,
      {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: invocation.windowsVerbatimArguments,
        env: buildChildEnv({ cwd }),
        maxBuffer: 8 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        settled = true;
        release?.();
        const output = `${stdout}${stderr}`.trim();
        if (!err) {
          resolve({ ok: true, output });
          return;
        }
        resolve({
          ok: false,
          output: output || `${manager} run ${step} could not complete: ${toErrorMessage(err)}`,
        });
      },
    );
    if (settled) return;
    release = limitChild(child, timeoutMs, signal);
  });
}

/**
 * Where a bare command resolves on PATH (with PATHEXT). On win32 the cmd.exe
 * shim always exists, so a missing toolchain never surfaces as ENOENT — it
 * exits 1 with "is not recognized", indistinguishable from a failed check.
 */
async function findWin32Command(command: string): Promise<string | undefined> {
  const exts = (process.env['PATHEXT'] ?? '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean);
  for (const rawDir of (process.env['PATH'] ?? '').split(path.delimiter)) {
    // cmd.exe accepts a quoted entry (`"C:\Program Files\Go\bin"`); joined
    // verbatim it names no file and an installed tool would read as missing.
    const dir = rawDir.trim().replace(/^"|"$/g, '');
    if (!dir) continue;
    for (const ext of ['', ...exts]) {
      if (ext === '' && !path.extname(command)) continue;
      const file = path.join(dir, command + ext);
      if (await exists(file)) return file;
    }
  }
  return undefined;
}

/**
 * How to start `command` here; undefined when it is not installed (win32 only,
 * elsewhere the spawn reports it). The full path matters: in a batch file that
 * `call` starts by a quoted bare name, `%~dp0` is the working directory, and
 * pnpm's own `pnpm.cmd` then looks for itself there and never runs.
 */
export async function commandInvocation(
  command: string,
  args: readonly string[],
): Promise<{ command: string; args: string[]; windowsVerbatimArguments: boolean } | undefined> {
  if (process.platform !== 'win32')
    return { command, args: [...args], windowsVerbatimArguments: false };
  const file = await findWin32Command(command);
  if (!file) return undefined;
  try {
    return buildWin32CmdShimInvocation(file, args);
  } catch {
    // A directory name with a shell metacharacter; the bare name may still do.
    return buildWin32CmdShimInvocation(command, args);
  }
}

async function runBinary(
  command: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  label: string,
): Promise<{ ok: boolean; output: string; missingBinary?: boolean }> {
  const invocation = await commandInvocation(command, args);
  if (!invocation) {
    return { ok: true, output: `verify skipped: ${command} not found`, missingBinary: true };
  }
  return new Promise((resolve) => {
    let settled = false;
    let release: (() => void) | undefined;
    const child = execFile(
      invocation.command,
      invocation.args,
      {
        cwd,
        windowsHide: true,
        windowsVerbatimArguments: invocation.windowsVerbatimArguments,
        env: buildChildEnv({ cwd }),
        maxBuffer: 8 * 1024 * 1024,
      },
      (err, stdout, stderr) => {
        settled = true;
        release?.();
        const output = `${stdout}${stderr}`.trim();
        if (!err) {
          resolve({ ok: true, output });
          return;
        }
        const code = (err as NodeJS.ErrnoException).code;
        if (code === 'ENOENT') {
          resolve({
            ok: true,
            output: `verify skipped: ${command} not found`,
            missingBinary: true,
          });
          return;
        }
        resolve({
          ok: false,
          output: output || `${label} could not complete: ${toErrorMessage(err)}`,
        });
      },
    );
    if (settled) return;
    release = limitChild(child, timeoutMs, signal);
  });
}

/** The checkout directory whose manifest decides what is verified. */
export async function resolveVerificationRoot(
  cwd: string,
  projectRoot?: string | undefined,
): Promise<{ root: string; parent: string }> {
  // Parent checkout tooling must never substitute its source for this checkout.
  let root = path.resolve(cwd);
  const parent = path.resolve(projectRoot ?? root);
  // Allow a subdirectory only within this checkout, never across a .git boundary.
  const rel = path.relative(parent, root);
  if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
    while (
      root !== parent &&
      !(await exists(path.join(root, '.git'))) &&
      !(await exists(path.join(root, 'package.json')))
    ) {
      if (
        (
          await Promise.all(
            [
              'Cargo.toml',
              'go.mod',
              'pyproject.toml',
              'Package.swift',
              'pubspec.yaml',
              'mix.exs',
            ].map((file) => exists(path.join(root, file))),
          )
        ).some(Boolean)
      )
        break;
      root = path.dirname(root);
    }
  }
  return { root, parent };
}

/** Run the same narrow package-script or native toolchain verification contract for every Goal host. */
export async function verifyGoalProject(
  options: GoalProjectVerifierOptions,
): Promise<GoalProjectVerificationResult> {
  const { root, parent } = await resolveVerificationRoot(options.cwd, options.projectRoot);
  const { signal } = options;
  const timeoutMs = options.timeoutMs ?? 120_000;
  const hasPackageJson = await exists(path.join(root, 'package.json'));

  if (!hasPackageJson) {
    if (await exists(path.join(root, 'Cargo.toml'))) {
      const targetDir = root;
      const res = await runBinary(
        'cargo',
        ['check', '--quiet'],
        targetDir,
        timeoutMs,
        signal,
        'cargo check',
      );
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[cargo check] ${res.output}` };
    }
    if (await exists(path.join(root, 'go.mod'))) {
      const targetDir = root;
      const res = await runBinary('go', ['vet', './...'], targetDir, timeoutMs, signal, 'go vet');
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[go vet] ${res.output}` };
    }
    if (await exists(path.join(root, 'pyproject.toml'))) {
      const targetDir = root;
      const res = await runBinary(
        'ruff',
        ['check', '--quiet', '.'],
        targetDir,
        timeoutMs,
        signal,
        'ruff check',
      );
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[ruff check] ${res.output}` };
    }
    if (await exists(path.join(root, 'Package.swift'))) {
      const targetDir = root;
      const res = await runBinary('swift', ['build'], targetDir, timeoutMs, signal, 'swift build');
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[swift build] ${res.output}` };
    }
    if (await exists(path.join(root, 'pubspec.yaml'))) {
      const targetDir = root;
      const res = await runBinary(
        'dart',
        ['analyze'],
        targetDir,
        timeoutMs,
        signal,
        'dart analyze',
      );
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[dart analyze] ${res.output}` };
    }
    if (await exists(path.join(root, 'mix.exs'))) {
      const targetDir = root;
      const res = await runBinary('mix', ['compile'], targetDir, timeoutMs, signal, 'mix compile');
      if (res.missingBinary) return { ok: true, skipped: true, output: res.output };
      return res.ok ? { ok: true } : { ok: false, output: `[mix compile] ${res.output}` };
    }
  }

  if (
    !(await exists(path.join(options.cwd, 'node_modules'))) &&
    !(await exists(path.join(options.projectRoot ?? root, 'node_modules')))
  ) {
    return { ok: true, skipped: true, output: 'verify skipped: node_modules not found' };
  }

  if (!hasPackageJson)
    return { ok: true, skipped: true, output: 'verify skipped: no checkout manifest' };
  const jsTargetDir = root;
  let scripts: Record<string, string>;
  try {
    scripts = await readScripts(jsTargetDir);
  } catch (err) {
    return {
      ok: false,
      output: `[verify] package.json could not be read: ${(err as Error).message}`,
    };
  }
  const steps = (options.steps ?? ['typecheck', 'lint']).filter(
    (step) => Object.hasOwn(scripts, step) && Boolean(scripts[step]),
  );
  if (steps.length === 0) {
    return { ok: true, skipped: true, output: 'verify skipped: no configured scripts' };
  }

  const manager = await detectPackageManager(jsTargetDir, parent);
  for (const step of steps) {
    if (signal?.aborted) return { ok: false, output: '[verify] aborted' };
    const result = await runStep(manager, step, jsTargetDir, timeoutMs, signal);
    if (!result.ok) return { ok: false, output: `[${step}] ${result.output}` };
  }
  return { ok: true };
}
