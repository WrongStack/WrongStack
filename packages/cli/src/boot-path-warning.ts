/**
 * Startup PATH check: the `wstack` binary is started by name by the things
 * around it (editors and ACP clients spawning `wstack acp`, MCP bridge
 * entries, mailbox helpers), so a binary that exists but is not on PATH makes
 * those integrations fail with a bare ENOENT far from the cause.
 *
 * The installers put the install directory on PATH; this only reports the
 * case where they were skipped (`WSTACK_NO_MODIFY_PATH`) or a shell did not
 * pick the change up yet. Pure helpers, exported for testing.
 */

import * as path from 'node:path';

export interface PathEnv {
  /** The PATH value to inspect. Defaults to the process environment. */
  readonly pathValue?: string | undefined;
  /** Platform deciding the separator and case rules. Defaults to the process. */
  readonly platform?: NodeJS.Platform | undefined;
}

function platformPath(platform: NodeJS.Platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function pathEntries(pathValue: string | undefined, platform: NodeJS.Platform): string[] {
  if (!pathValue) return [];
  const separator = platform === 'win32' ? ';' : ':';
  return pathValue
    .split(separator)
    .map((entry) => entry.trim().replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

/** Normalize one directory for comparison: no trailing separators. */
function comparable(dir: string, platform: NodeJS.Platform): string {
  const normalized = platformPath(platform).normalize(dir);
  return platform === 'win32'
    ? normalized.replace(/[\\/]+$/, '').toLowerCase()
    : normalized.replace(/\/+$/, '');
}

/**
 * Whether `dir` is listed in PATH. Windows entries compare case-insensitively
 * and may be quoted; empty entries (a trailing separator) are ignored.
 */
export function isDirOnPath(dir: string, env: PathEnv = {}): boolean {
  const platform = env.platform ?? process.platform;
  const pathValue = env.pathValue ?? process.env.PATH ?? process.env.Path;
  const want = comparable(dir, platform);
  return pathEntries(pathValue, platform).some((entry) => comparable(entry, platform) === want);
}

/**
 * The running `wstack` executable, or undefined when this process is a
 * development runtime (bun/node). Only a real installed binary is worth
 * warning about; a checkout run from `node_modules` or a bun path is not.
 */
export function installedWstackExecutable(
  execPath: string,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const base = platformPath(platform).basename(execPath).toLowerCase();
  return /^(wstack|wrongstack)(\.exe)?$/.test(base) ? execPath : undefined;
}

/**
 * The warning to print when the running wstack binary's directory is missing
 * from PATH, or undefined when nothing should be shown.
 */
export function wstackPathWarning(opts: { execPath: string; env?: PathEnv }): string | undefined {
  const env = opts.env ?? {};
  const platform = env.platform ?? process.platform;
  const executable = installedWstackExecutable(opts.execPath, platform);
  if (!executable) return undefined;
  const dir = platformPath(platform).dirname(executable);
  if (isDirOnPath(dir, env)) return undefined;
  const fix =
    platform === 'win32'
      ? 'Re-run the installer to add it to your user PATH, then open a new terminal.'
      : `Add it to your shell profile: export PATH='${dir}':$PATH`;
  return [
    '⚠ wstack is not on your PATH.',
    `  Editors, ACP clients and MCP bridges start wstack by name and may not find ${executable}.`,
    `  ${fix}`,
  ].join('\n');
}
