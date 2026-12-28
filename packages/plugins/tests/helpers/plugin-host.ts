/** A temporary project directory and a minimal plugin host for behaviour tests. */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

export interface RegisteredHook {
  event: string;
  matcher: string;
  // biome-ignore lint/suspicious/noExplicitAny: hook inputs differ per plugin
  run: (input: { toolName: string; toolInput: Record<string, unknown> }) => any;
}

export interface LoadedPlugin {
  hooks: RegisteredHook[];
  // biome-ignore lint/suspicious/noExplicitAny: tool inputs and results differ per plugin
  tools: Record<string, { execute: (input: any) => Promise<any> }>;
}

/** Run a plugin's setup against a fake API and return what it registered. */
export async function loadPlugin(
  plugin: unknown,
  name: string,
  options: Record<string, unknown> = {},
): Promise<LoadedPlugin> {
  const loaded: LoadedPlugin = { hooks: [], tools: {} };
  const quiet = () => {};
  await (plugin as { setup: (api: unknown) => unknown }).setup({
    config: { extensions: { [name]: { enabled: true, ...options } } },
    registerHook: (event: string, matcher: string, run: RegisteredHook['run']) => {
      loaded.hooks.push({ event, matcher, run });
      return quiet;
    },
    tools: {
      register: (tool: { name: string; execute: LoadedPlugin['tools'][string]['execute'] }) => {
        loaded.tools[tool.name] = tool;
      },
    },
    log: { info: quiet, warn: quiet, debug: quiet, error: quiet },
    metrics: { counter: quiet },
    onEvent: () => quiet,
  });
  return loaded;
}

export interface TempProject {
  root: string;
  put: (file: string, text: string) => void;
  read: (file: string) => string;
  git: (...args: string[]) => string;
  commitAll: () => void;
  remove: () => void;
}

export function tempProject(): TempProject {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'wstack-plugin-')));
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true },
    );
  return {
    root,
    git,
    put: (file, text) => {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    },
    read: (file) => readFileSync(join(root, file), 'utf8'),
    commitAll: () => {
      git('init', '-q');
      git('add', '-A');
      git('commit', '-qm', 'chore: base');
    },
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
