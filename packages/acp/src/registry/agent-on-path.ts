import { accessSync, constants, readdirSync, statSync } from 'node:fs';
import { extname, isAbsolute, join } from 'node:path';

function userBinDirs(env: NodeJS.ProcessEnv, windows: boolean): string[] {
  const candidates: string[] = [];
  if (windows) {
    if (env.APPDATA) candidates.push(join(env.APPDATA, 'npm'));
    if (env.LOCALAPPDATA) {
      candidates.push(
        join(env.LOCALAPPDATA, 'pnpm'),
        join(env.LOCALAPPDATA, 'agy', 'bin'),
        join(env.LOCALAPPDATA, 'qwen-code', 'bin'),
      );
    }
    const home = env.USERPROFILE ?? env.HOME;
    if (home) {
      candidates.push(
        join(home, '.bun', 'bin'),
        join(home, '.local', 'bin'),
        join(home, '.cargo', 'bin'),
        join(home, 'bin'),
        join(home, '.claude', 'local'),
        join(home, '.opencode', 'bin'),
        join(home, '.kimi-code', 'bin'),
        join(home, '.kimi', 'bin'),
        join(home, '.minimax', 'bin'),
        join(home, '.grok', 'bin'),
        join(home, '.factory', 'bin'),
        join(home, '.kiro', 'bin'),
      );
    }
  } else {
    const home = env.HOME;
    if (home) {
      candidates.push(
        join(home, '.local', 'bin'),
        join(home, '.bun', 'bin'),
        join(home, '.cargo', 'bin'),
        join(home, '.npm-global', 'bin'),
        join(home, 'bin'),
        join(home, '.claude', 'local'),
        join(home, '.opencode', 'bin'),
        join(home, '.kimi-code', 'bin'),
        join(home, '.kimi', 'bin'),
        join(home, '.minimax', 'bin'),
        join(home, '.grok', 'bin'),
        join(home, '.factory', 'bin'),
        join(home, '.kiro', 'bin'),
      );
    }
    candidates.push('/opt/homebrew/bin', '/usr/local/bin');
  }
  return candidates.filter(isAbsolute);
}

function searchDirectories(env: NodeJS.ProcessEnv, windows: boolean): string[] {
  return [
    ...new Set([
      ...(env.PATH ?? env.Path ?? '')
        .split(windows ? ';' : ':')
        .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
        .filter(isAbsolute),
      ...userBinDirs(env, windows),
    ]),
  ];
}

/** Resolve an executable's absolute path without launching it, or `null` if not found. */
export function resolveAcpCommandPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const windows = platform === 'win32';
  const extensions = windows ? ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')] : [''];

  const paths = isAbsolute(command)
    ? [command]
    : /[/\\]/.test(command)
      ? []
      : searchDirectories(env, windows).map((dir) => join(dir, command));
  let fallback: string | null = null;
  for (const base of paths) {
    for (const ext of extensions) {
      const file = base + ext;
      try {
        // On Windows a full catalog checks thousands of absent PATH × PATHEXT
        // candidates. Don't construct an exception for each ordinary miss.
        if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
        if (!windows) accessSync(file, constants.X_OK);
        // npm also writes an extensionless POSIX script. Keep it only as a
        // fallback so it cannot hide a Windows launcher in this or a later dir.
        if (windows && !ext && !extname(base)) {
          fallback ??= file;
          continue;
        }
        return file;
      } catch {
        // continue searching
      }
    }
  }
  return fallback;
}

/** One inventory only. On Windows, avoid thousands of blocking stat calls for
 * absent combinations of command, search directory and PATHEXT. A hit still
 * needs the real file check; a directory we cannot enumerate falls back to it. */
export function createAcpCommandProbe(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): (command: string) => boolean {
  const direct = (command: string) => acpCommandOnPath(command, env, platform);
  if (platform !== 'win32') return direct;
  const directories = new Map<string, Set<string> | null>();
  const extensions = ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')];
  const dirs = searchDirectories(env, true);
  return (command) => {
    if (/[/\\:]/.test(command)) return direct(command);
    const candidates = extensions.map((ext) => (command + ext).toLowerCase());
    for (const dir of dirs) {
      let names = directories.get(dir);
      if (names === undefined) {
        try {
          names = new Set(readdirSync(dir).map((name) => name.toLowerCase()));
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          names = code === 'ENOENT' || code === 'ENOTDIR' ? new Set() : null;
        }
        directories.set(dir, names);
      }
      if (names === null || candidates.some((file) => names.has(file))) {
        if (direct(join(dir, command))) return true;
      }
    }
    return false;
  };
}

/** Check for an executable without launching it. */
export function acpCommandOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return resolveAcpCommandPath(command, env, platform) !== null;
}
