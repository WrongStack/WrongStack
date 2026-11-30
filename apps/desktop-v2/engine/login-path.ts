/**
 * The user's PATH for an engine the Desktop app started.
 *
 * A macOS app opened from Finder, the Dock or Spotlight (and many Linux desktop launchers) gets
 * launchd's PATH, `/usr/bin:/bin:/usr/sbin:/sbin`, not the one the user's shell builds. MCP
 * servers are usually `npx`, `uvx`, `bunx` or `node` commands from Homebrew, nvm, volta, bun or
 * uv, so none of them could start, while the same configuration worked from a terminal. The
 * engine reads the PATH of the user's login shell (as VS Code does) and puts it first.
 *
 * Interactive login shells can be slow (frameworks, version managers), and Desktop starts an
 * engine per conversation, so the PATH is cached: an engine uses the cached one at once and
 * refreshes the cache in the background; only the very first engine waits for the shell.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import * as path from 'node:path';

const MARKER = '__WRONGSTACK_LOGIN_PATH__';
/** Prints the environment between two markers, so a noisy rc file cannot be mistaken for it. */
const PRINT_ENV = `echo ${MARKER}; env; echo ${MARKER}`;
/** The longest the first engine waits for the shell before it carries on with the fallbacks. */
export const LOGIN_SHELL_TIMEOUT_MS = 4_000;
/** A background read blocks nothing, so a slow rc file gets longer there. */
export const LOGIN_SHELL_BACKGROUND_TIMEOUT_MS = 20_000;

export interface LoginPathCache {
  shell: string;
  /** Empty when the shell printed no PATH; engines then stop waiting for it at boot. */
  path: string;
  savedAt: number;
}

export interface LoginPathHost {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
  isDirectory(dir: string): boolean;
  readCache(): string | undefined;
  writeCache(text: string): void;
  /** Run the shell and return its stdout, or undefined when it failed or timed out. */
  runShell(shell: string, args: string[], timeoutMs: number): string | undefined;
  runShellInBackground(
    shell: string,
    args: string[],
    timeoutMs: number,
    done: (stdout: string | undefined) => void,
  ): void;
  now(): number;
}

/** The PATH printed between the markers, or undefined when the output holds none. */
export function pathFromShellOutput(output: string | undefined): string | undefined {
  if (!output) return undefined;
  const start = output.indexOf(MARKER);
  const end = output.indexOf(MARKER, start + MARKER.length);
  if (start < 0 || end < 0) return undefined;
  for (const line of output.slice(start + MARKER.length, end).split(/\r?\n/)) {
    if (line.startsWith('PATH=')) {
      const value = line.slice('PATH='.length).trim();
      return value || undefined;
    }
  }
  return undefined;
}

/** The user's login shell: `$SHELL` when it is an absolute path, else the platform's default. */
export function loginShell(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): string {
  const shell = env['SHELL']?.trim();
  if (shell && path.posix.isAbsolute(shell)) return shell;
  return platform === 'darwin' ? '/bin/zsh' : '/bin/sh';
}

/** Directories tools commonly install into, whether or not the shell's PATH names them. */
export function commonToolDirs(platform: NodeJS.Platform, home: string): string[] {
  const inHome = ['.bun/bin', '.local/bin', '.volta/bin', '.cargo/bin', '.deno/bin'].map((dir) =>
    path.posix.join(home, dir),
  );
  const system =
    platform === 'darwin'
      ? ['/opt/homebrew/bin', '/opt/homebrew/sbin', '/usr/local/bin', '/usr/local/sbin']
      : ['/usr/local/bin', '/usr/local/sbin', '/snap/bin'];
  return [...system, ...inHome];
}

/**
 * Join PATH lists in order, keeping the first copy of each directory. Relative entries (`.`,
 * `node_modules/.bin`) are dropped: the engine runs in the project, so they would find
 * commands inside it.
 */
export function mergePaths(...lists: (string | undefined)[]): string {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const dir of (list ?? '').split(':')) {
      if (!dir.startsWith('/') || seen.has(dir)) continue;
      seen.add(dir);
      merged.push(dir);
    }
  }
  return merged.join(':');
}

/** The cached PATH for `shell`: a string ('' after a failed read), or undefined when none. */
function readCache(host: LoginPathHost, shell: string): string | undefined {
  try {
    const cached = JSON.parse(host.readCache() ?? '') as Partial<LoginPathCache>;
    return cached.shell === shell && typeof cached.path === 'string' ? cached.path : undefined;
  } catch {
    return undefined;
  }
}

function saveCache(host: LoginPathHost, shell: string, value: string): void {
  try {
    const entry: LoginPathCache = { shell, path: value, savedAt: host.now() };
    host.writeCache(`${JSON.stringify(entry)}\n`);
  } catch {
    // A cache that cannot be written only means the next engine asks the shell again.
  }
}

export interface AdoptedPath {
  path: string;
  /** Where the shell's PATH came from: the cache, the shell just now, or neither. */
  source: 'cache' | 'shell' | 'none';
}

/**
 * Put the login shell's PATH (then the inherited one, then the common tool directories that
 * exist) into `host.env.PATH`. Windows apps inherit the user's PATH, so nothing changes there;
 * `WRONGSTACK_DESKTOP_LOGIN_PATH=0` turns it off.
 */
export function adoptLoginPath(host: LoginPathHost): AdoptedPath | undefined {
  if (host.platform === 'win32' || host.env['WRONGSTACK_DESKTOP_LOGIN_PATH'] === '0') return;
  const shell = loginShell(host.env, host.platform);
  const args = ['-ilc', PRINT_ENV];
  const fallbacks = commonToolDirs(host.platform, host.home)
    .filter((dir) => host.isDirectory(dir))
    .join(':');
  const apply = (shellPath: string | undefined) => {
    host.env['PATH'] = mergePaths(shellPath, host.env['PATH'], fallbacks);
    return host.env['PATH'];
  };
  // Tools installed since the cache was written, or a shell too slow for the boot wait, reach
  // this engine when the background read lands, and every later engine through the cache.
  const refresh = () =>
    host.runShellInBackground(shell, args, LOGIN_SHELL_BACKGROUND_TIMEOUT_MS, (stdout) => {
      const fresh = pathFromShellOutput(stdout);
      if (!fresh) return;
      saveCache(host, shell, fresh);
      apply(fresh);
    });
  const cached = readCache(host, shell);
  if (cached !== undefined) {
    refresh();
    return { path: apply(cached || undefined), source: cached ? 'cache' : 'none' };
  }
  const fresh = pathFromShellOutput(host.runShell(shell, args, LOGIN_SHELL_TIMEOUT_MS));
  // A failure is cached too, so the next engines do not each wait for the same slow shell.
  saveCache(host, shell, fresh ?? '');
  if (!fresh) refresh();
  return { path: apply(fresh), source: fresh ? 'shell' : 'none' };
}

/** Most a shell may print before its output is ignored (an `env` dump is a few kilobytes). */
const SHELL_OUTPUT_LIMIT = 1024 * 1024;

/** The real machine; `childEnv` is the environment the shell starts with. */
export function systemLoginPathHost(cacheFile: string, childEnv: NodeJS.ProcessEnv): LoginPathHost {
  const home = childEnv['HOME'] || homedir();
  return {
    platform: process.platform,
    env: process.env,
    home,
    isDirectory: (dir) => {
      try {
        return statSync(dir).isDirectory();
      } catch {
        return false;
      }
    },
    readCache: () => {
      try {
        return readFileSync(cacheFile, 'utf8');
      } catch {
        return undefined;
      }
    },
    writeCache: (text) => {
      mkdirSync(path.dirname(cacheFile), { recursive: true });
      // Engines start together; a reader must never see half a file.
      const temporary = `${cacheFile}.${process.pid}.tmp`;
      writeFileSync(temporary, text);
      renameSync(temporary, cacheFile);
    },
    runShell: (shell, args, timeoutMs) => {
      try {
        const result = spawnSync(shell, args, {
          encoding: 'utf8',
          // Never the project: an rc file may act on the directory it starts in (direnv, nvm).
          cwd: home,
          env: childEnv,
          stdio: ['ignore', 'pipe', 'ignore'],
          timeout: timeoutMs,
          // Interactive shells ignore SIGTERM.
          killSignal: 'SIGKILL',
          maxBuffer: SHELL_OUTPUT_LIMIT,
          windowsHide: true,
        });
        // An rc file that fails still lets the shell print the environment; the markers decide.
        return typeof result.stdout === 'string' ? result.stdout : undefined;
      } catch {
        return undefined;
      }
    },
    runShellInBackground: (shell, args, timeoutMs, done) => {
      let output = '';
      let finished = false;
      const finish = (value: string | undefined) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        done(value);
      };
      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(shell, args, {
          cwd: home,
          env: childEnv,
          stdio: ['ignore', 'pipe', 'ignore'],
          windowsHide: true,
        });
      } catch {
        finished = true;
        return;
      }
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        finish(undefined);
      }, timeoutMs);
      timer.unref();
      child.stdout?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        output += chunk;
        if (output.length > SHELL_OUTPUT_LIMIT) {
          child.kill('SIGKILL');
          finish(undefined);
        }
      });
      child.once('error', () => finish(undefined));
      child.once('close', () => finish(output));
      child.unref();
    },
    now: () => Date.now(),
  };
}
