import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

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

/** Resolve an executable's absolute path without launching it, or `null` if not found. */
export function resolveAcpCommandPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | null {
  const windows = platform === 'win32';
  const extensions = windows ? ['', ...(env.PATHEXT ?? '.COM;.EXE;.BAT;.CMD').split(';')] : [''];
  const searchDirs = [
    ...new Set([
      ...(env.PATH ?? env.Path ?? '')
        .split(windows ? ';' : ':')
        .map((dir) => dir.trim().replace(/^"(.*)"$/, '$1'))
        .filter(isAbsolute),
      ...userBinDirs(env, windows),
    ]),
  ];
  const paths = isAbsolute(command)
    ? [command]
    : /[/\\]/.test(command)
      ? []
      : searchDirs.map((dir) => join(dir, command));
  for (const base of paths) {
    for (const ext of extensions) {
      const file = base + ext;
      try {
        accessSync(file, windows ? constants.F_OK : constants.X_OK);
        if (statSync(file).isFile()) return file;
      } catch {
        // continue searching
      }
    }
  }
  return null;
}

/** Check for an executable without launching it. */
export function acpCommandOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return resolveAcpCommandPath(command, env, platform) !== null;
}
