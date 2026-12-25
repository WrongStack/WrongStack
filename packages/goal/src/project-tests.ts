import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import { buildChildEnv, stripAnsi } from '@wrongstack/core/utils';
import {
  commandInvocation,
  detectPackageManager,
  exists,
  readScripts,
} from './project-verifier.js';
import { isGoalCommandDenied, runCaptured, type VerifyCommandResult } from './verify-command.js';

export interface ProjectTestResult {
  /**
   * `none`: the project has no tests. `not_run`: it has, or may have, tests
   * and they gave no verdict. Neither one is a pass.
   */
  status: 'passed' | 'failed' | 'none' | 'not_run' | 'aborted';
  /** The command as a person would type it. */
  command?: string | undefined;
  /** Why there is no verdict, or what failed. */
  detail?: string | undefined;
}

export interface ProjectTestOptions {
  root: string;
  projectRoot: string;
  timeoutMs: number;
  signal?: AbortSignal | undefined;
}

interface TestCommand {
  command: string;
  args: string[];
  /** Whether this finished run says that there was nothing to test. */
  foundNone(result: VerifyCommandResult): boolean;
}

/** `npm init` writes `echo "Error: no test specified" && exit 1`. */
const NPM_PLACEHOLDER = /\bno test specified\b/i;
/** A script that is one direct runner call, so the runner's own words decide. */
const DIRECT_RUNNER =
  /^(?:(?:npx|bunx|bun x|pnpm exec|yarn)\s+)?(?:vitest|jest|mocha|bun(?:\s+--bun)?\s+test)\b[^&|;]*$/;
const RUNNER_FOUND_NONE =
  /^\s*(?:No test files found\b|No tests found\b|Error: No test files found\b|error: 0 test files matching\b)/im;

async function jsTests(root: string, projectRoot: string): Promise<TestCommand | string> {
  // An unreadable manifest already failed the checks that run before this.
  const script = (await readScripts(root))['test']?.trim();
  if (!script) return 'package.json has no "test" script';
  if (NPM_PLACEHOLDER.test(script)) return 'the "test" script is the npm placeholder';
  const direct = DIRECT_RUNNER.test(script);
  return {
    command: await detectPackageManager(root, projectRoot),
    args: ['run', 'test'],
    foundNone: ({ code, out }) => code !== 0 && direct && RUNNER_FOUND_NONE.test(out),
  };
}

/** The native test command of the first manifest found, or why there is none. */
async function nativeTests(root: string): Promise<TestCommand | string> {
  const has = (name: string): Promise<boolean> => exists(path.join(root, name));
  if (await has('Cargo.toml'))
    return {
      command: 'cargo',
      args: ['test', '--quiet'],
      foundNone: ({ code, out }) => {
        const counts = [...out.matchAll(/^running (\d+) tests?$/gm)];
        return code === 0 && counts.every((match) => match[1] === '0');
      },
    };
  if (await has('go.mod'))
    return {
      command: 'go',
      args: ['test', './...'],
      foundNone: ({ code, out }) => code === 0 && !/^ok\s/m.test(out),
    };
  if (await has('pyproject.toml'))
    return { command: 'pytest', args: ['-q'], foundNone: ({ code }) => code === 5 };
  if (await has('Package.swift'))
    return {
      command: 'swift',
      args: ['test'],
      foundNone: ({ code, out }) => code !== 0 && /^error: no tests found\b/im.test(out),
    };
  if (await has('pubspec.yaml')) {
    if (!(await has('test'))) return 'the project has no test directory';
    const flutter = /^\s+sdk:\s*flutter\s*$/m.test(
      await fsp.readFile(path.join(root, 'pubspec.yaml'), 'utf8'),
    );
    return {
      command: flutter ? 'flutter' : 'dart',
      args: ['test'],
      // package:test exits 79 when no test ran.
      foundNone: ({ code }) => code === 79,
    };
  }
  if (await has('mix.exs')) {
    if (!(await has('test')) && !(await has('apps'))) return 'the project has no test directory';
    return {
      command: 'mix',
      args: ['test'],
      foundNone: ({ code, out }) => code === 0 && /^There are no tests to run\s*$/m.test(out),
    };
  }
  return 'no known test command for this project';
}

/** Whether the manifest needs packages that nobody installed. */
async function dependenciesMissing(root: string, projectRoot: string): Promise<boolean> {
  if (await exists(path.join(root, 'node_modules'))) return false;
  if (await exists(path.join(projectRoot, 'node_modules'))) return false;
  const manifest = await readManifest(root);
  return ['dependencies', 'devDependencies'].some(
    (key) => Object.keys((manifest[key] as object | undefined) ?? {}).length > 0,
  );
}

/**
 * A Goal checkout lies inside the project, so Node finds the project's
 * `node_modules` above it. Its links to workspace packages lead to the main
 * checkout: a test there passes on a package that the Goal broke.
 */
export async function borrowsWorkspacePackages(
  root: string,
  projectRoot: string,
): Promise<boolean> {
  if (root === projectRoot || !(await exists(path.join(root, 'package.json')))) return false;
  if (await exists(path.join(root, 'node_modules'))) return false;
  if (await exists(path.join(root, 'pnpm-workspace.yaml'))) return true;
  return Boolean((await readManifest(root))['workspaces']);
}

async function readManifest(root: string): Promise<Record<string, unknown>> {
  const raw = await fsp.readFile(path.join(root, 'package.json'), 'utf8');
  return JSON.parse(raw.replace(/^\uFEFF/, '')) as Record<string, unknown>;
}

export function formatLimit(ms: number): string {
  return ms >= 60_000 ? `${Math.round(ms / 6_000) / 10} min` : `${Math.round(ms / 100) / 10} s`;
}

const EXCERPT_LINES = 25;
const EXCERPT_CHARS = 2_000;
/** What a package manager adds around a failed script; it says nothing new. */
const MANAGER_NOISE =
  /^\s*(?:npm (?:ERR!|error|notice)\b|[>$] \S|(?:\[)?ELIFECYCLE|error: script "[^"]+" exited|error Command failed|info Visit )/;
const FAILURE_LINE =
  /^\s*(?:FAIL(?:ED)?\b|--- FAIL|not ok\b|[✗✕×✖]|\(fail\)|E\s{2,}|error\b|\w*Error:|test .+ \.\.\. FAILED|thread '.+' panicked|panicked at)|\berror TS\d+/;

/** The lines that say what failed, else the end of the output; short enough to read. */
export function failureExcerpt(output: string): string {
  const lines = stripAnsi(output)
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() && !MANAGER_NOISE.test(line));
  const failing = [...new Set(lines.filter((line) => FAILURE_LINE.test(line)))];
  // Few marked lines are kept together with the summary at the end.
  const kept = failing.length
    ? [...new Set([...failing.slice(0, EXCERPT_LINES - 8), ...lines.slice(-8)])]
    : lines.slice(-EXCERPT_LINES);
  const text = kept.join('\n');
  if (text.length <= EXCERPT_CHARS) return text;
  // A cut inside a surrogate pair would leave ill-formed text in the saved run.
  return `${text.slice(0, EXCERPT_CHARS).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

/** Run the project's own tests once and say what that proved. */
export async function runProjectTests(options: ProjectTestOptions): Promise<ProjectTestResult> {
  const { root, projectRoot, timeoutMs, signal } = options;
  const js = await exists(path.join(root, 'package.json'));
  const tests = js ? await jsTests(root, projectRoot) : await nativeTests(root);
  if (typeof tests === 'string') return { status: 'none', detail: tests };
  const command = [tests.command, ...tests.args].join(' ');
  if (js && (await dependenciesMissing(root, projectRoot)))
    return { status: 'not_run', command, detail: 'the project dependencies are not installed' };
  if (js && (await borrowsWorkspacePackages(root, projectRoot)))
    return {
      status: 'not_run',
      command,
      detail:
        'this checkout has no node_modules, so its workspace packages would be tested in the version of the main checkout. Set WRONGSTACK_GOAL_TEST_CMD to a script that installs first',
    };
  if (isGoalCommandDenied(tests.command))
    return { status: 'not_run', command, detail: `tools.exec.deny refuses ${tests.command}` };
  const missing: ProjectTestResult = {
    status: 'not_run',
    command,
    detail: `${tests.command} was not found`,
  };
  const invocation = await commandInvocation(tests.command, tests.args);
  if (!invocation) return missing;
  const env = buildChildEnv({ cwd: root });
  const result = await runCaptured(invocation.command, invocation.args, {
    cwd: root,
    windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    // Runners that default to watch mode run once under CI.
    env: { ...env, CI: env['CI'] ?? 'true' },
    timeoutMs,
    signal,
  });
  if (result.aborted) return { status: 'aborted', command };
  if (result.missing) return missing;
  if (result.timedOut)
    return {
      status: 'not_run',
      command,
      detail: `they did not finish within ${formatLimit(timeoutMs)}. Set WRONGSTACK_GOAL_TEST_CMD to a shorter test command`,
    };
  // Runners colour their summary when the environment forces it.
  if (tests.foundNone({ ...result, out: stripAnsi(result.out) }))
    return { status: 'none', command, detail: 'no tests were found' };
  if (result.code === 0) return { status: 'passed', command };
  return {
    status: 'failed',
    command,
    detail: `exit code ${result.code}\n${failureExcerpt(result.out)}`.trim(),
  };
}
