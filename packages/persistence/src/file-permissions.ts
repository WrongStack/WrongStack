/**
 * Owner-only file hardening, on both POSIX and Windows.
 *
 * WS-045: this lived as a private function inside `secret-vault.ts` and was
 * therefore reachable only by the config file. Every other secret WrongStack
 * writes — the HQ `auth.json` (bearer tokens), `runtime.json` (local client
 * token), the vault `.key` — got `chmod(0o600)` at best, which on Windows is
 * a no-op for everything except the read-only bit: the file stayed readable by
 * every other account on the machine. One exported module so a new secret file
 * has an obvious thing to call.
 *
 * ## Why it lives in `@wrongstack/persistence`
 *
 * It started in `@wrongstack/core/security`, which put it out of reach of the
 * one project daemon that needed it most: `@wrongstack/kanban` depends only on
 * this package, and it cannot depend on core — core already depends on kanban,
 * so that edge would close a cycle. Every project daemon writes a metadata
 * file holding its per-process IPC auth token, and every one of them needs the
 * same owner-only guarantee, so the helper belongs next to `atomicWrite`: a
 * dependency-free filesystem primitive that all of core, kanban, sage and
 * tools already import. `@wrongstack/core/security` re-exports it, so existing
 * callers are unchanged.
 *
 * @module file-permissions
 */

import * as childProcess from 'node:child_process';
import * as fsPromises from 'node:fs/promises';
import * as os from 'node:os';
import { promisify } from 'node:util';

let _cachedExecFileAsync:
  | ((
      file: string,
      args: readonly string[],
      options?: object,
    ) => Promise<{ stdout: string; stderr: string }>)
  | undefined;

type ChmodFn = (path: string, mode: number) => Promise<void>;
type StatFn = (path: string) => Promise<unknown>;

/**
 * Test seam. `chmod`/`stat` are deliberately left undefined here and resolved
 * from `node:fs/promises` at call time (see `getChmod`/`getStat`): reading
 * those bindings at module load makes every suite that partially mocks
 * `node:fs/promises` fail on *import* of this module — and this module is
 * pulled in transitively by `atomicWrite`, so that is most of them.
 */
export const _filePermOps = {
  platform: process.platform,
  chmod: undefined as ChmodFn | undefined,
  stat: undefined as StatFn | undefined,
  userInfo: undefined as typeof os.userInfo | undefined,
  execFileAsync: undefined as
    | ((
        file: string,
        args: readonly string[],
        options?: object,
      ) => Promise<{ stdout: string; stderr: string }>)
    | undefined,
};

function getUserInfo(): typeof os.userInfo {
  return _filePermOps.userInfo ?? os.userInfo;
}

function getChmod(): ChmodFn {
  return _filePermOps.chmod ?? (fsPromises.chmod as unknown as ChmodFn);
}

function getStat(): StatFn {
  return _filePermOps.stat ?? (fsPromises.stat as unknown as StatFn);
}

function getExecFileAsync() {
  if (_filePermOps.execFileAsync !== undefined) return _filePermOps.execFileAsync;
  if (!_cachedExecFileAsync) {
    _cachedExecFileAsync = promisify(childProcess.execFile);
  }
  return _cachedExecFileAsync;
}

/** Owner read/write, nothing for group or other. */
export const SECRET_FILE_MODE = 0o600;

/** Owner-only directory: enter + list + write. */
export const SECRET_DIR_MODE = 0o700;

export interface RestrictPermissionsOptions {
  warn?: ((msg: string) => void) | undefined;
  /** Label used in warnings, e.g. `secret-vault` or `hq-auth`. */
  label?: string | undefined;
}

/**
 * Restrict a file to owner-only access.
 *
 * POSIX: `chmod 0600`. Windows: `chmod` cannot express this, so we use
 * `icacls` to drop inherited ACEs and grant the current user alone.
 *
 * Failures are warned, never thrown — a hardening step must not be able to
 * block the write it protects, and `icacls` is absent in some minimal
 * environments (containers, WINE, restricted CI images).
 */
/** F71: bound for one icacls invocation (observed normal: <2.5s, loaded D:). */
const ICACLS_TIMEOUT_MS = 10_000;

/**
 * F71 (WS-045 infrastructure): icacls can stall indefinitely — antivirus
 * interception, ACL propagation on directories with many children (observed
 * >90s on a 1830-entry directory). The hardening contract is "a hardening step
 * must not be able to block the write it protects", so bound the spawn:
 * execFile's timeout kills the real child, and the race settles even an
 * injected/unresponsive exec. The rejection lands in the best-effort catch
 * below, which warns and returns.
 */
function icaclsBounded(
  invoke: () => Promise<{ stdout: string; stderr: string }>,
): Promise<{ stdout: string; stderr: string }> {
  const spawned = invoke();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`icacls timed out after ${ICACLS_TIMEOUT_MS}ms`)),
      ICACLS_TIMEOUT_MS,
    );
    spawned.then(
      (result) => {
        clearTimeout(timer);
        resolve(result);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function applyPermissions(
  targetPath: string,
  isDir: boolean,
  opts?: RestrictPermissionsOptions,
): Promise<void> {
  const label = opts?.label ?? 'file-permissions';
  const warn = opts?.warn ?? ((msg: string) => console.warn(msg));
  if (_filePermOps.platform === 'win32') {
    try {
      const user = windowsAccountName();
      if (!user) {
        warn(
          `[${label}] Could not determine the current Windows user for ${targetPath}; skipping icacls hardening.`,
        );
        return;
      }
      // Remove inherited ACEs. For directories, include (OI)(CI) so child files
      // and subdirectories inherit full control only to the current user.
      const execFn = getExecFileAsync();
      if (!execFn) {
        warn(`[${label}] child_process.execFile unavailable on this platform.`);
        return;
      }
      const perm = isDir ? `${user}:(OI)(CI)(F)` : `${user}:(F)`;
      try {
        await icaclsBounded(() =>
          execFn('icacls', [targetPath, '/inheritance:r', '/grant:r', perm], {
            windowsHide: true,
            timeout: ICACLS_TIMEOUT_MS,
          }),
        );
      } catch (firstError) {
        const slashIdx = user.indexOf('\\');
        const bareUser = slashIdx > 0 ? user.slice(slashIdx + 1) : '';
        if (bareUser && _filePermOps.execFileAsync === undefined) {
          const barePerm = isDir ? `${bareUser}:(OI)(CI)(F)` : `${bareUser}:(F)`;
          await icaclsBounded(() =>
            execFn('icacls', [targetPath, '/inheritance:r', '/grant:r', barePerm], {
              windowsHide: true,
              timeout: ICACLS_TIMEOUT_MS,
            }),
          );
        } else {
          throw firstError;
        }
      }
    } catch (error) {
      // Best-effort: icacls may not be available in all environments. A file
      // that vanished mid-hardening (daemon restart, test teardown racing the
      // spawn) has nothing left to protect, so only real failures on live
      // files warn — and the warning carries icacls's own error so operators
      // can act on it instead of guessing.
      if (await pathIsGone(targetPath)) return;
      const reason = formatPermissionError(error);
      warn(
        `[${label}] Could not restrict permissions on ${targetPath} (${reason}) — it may be readable by other users on this system.`,
      );
    }
  } else {
    try {
      await getChmod()(targetPath, isDir ? SECRET_DIR_MODE : SECRET_FILE_MODE);
    } catch (error) {
      // The documented contract is "failures are warned, never thrown", and
      // silence here is not a no-op: EPERM (a bind-mounted or NFS file owned
      // by another uid) or EOPNOTSUPP (exotic mounts) leaves the secret
      // group/world-readable with no operator signal. Same settle semantics
      // as the Windows branch above — a path that vanished mid-hardening has
      // nothing left to protect, a live one gets the warning.
      if (await pathIsGone(targetPath)) return;
      const reason = formatPermissionError(error);
      warn(
        `[${label}] Could not restrict permissions on ${targetPath} (${reason}) — it may be readable by other users on this system.`,
      );
    }
  }
}

function formatPermissionError(error: unknown): string {
  try {
    return error instanceof Error ? error.message : String(error);
  } catch {
    return 'unknown error';
  }
}

/**
 * Restrict a file to owner-only access.
 *
 * POSIX: `chmod 0600`. Windows: `chmod` cannot express this, so we use
 * `icacls` to drop inherited ACEs and grant the current user alone.
 *
 * Failures are warned, never thrown — a hardening step must not be able to
 * block the write it protects, and `icacls` is absent in some minimal
 * environments (containers, WINE, restricted CI images).
 */
export async function restrictFilePermissions(
  filePath: string,
  opts?: RestrictPermissionsOptions,
): Promise<void> {
  return applyPermissions(filePath, false, opts);
}

/** True when the path no longer exists — there is nothing left to harden. */
async function pathIsGone(filePath: string): Promise<boolean> {
  try {
    await getStat()(filePath);
    return false;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return code === 'ENOENT' || (error instanceof Error && error.message.includes('ENOENT'));
  }
}

/**
 * `restrictFilePermissions` for a directory: `chmod 0700` on POSIX, the same
 * icacls treatment (applied recursively to new children via inheritance) on
 * Windows. Use on the directory that holds secret files so a file created
 * there by a path we do not control still lands owner-only.
 */
export async function restrictDirPermissions(
  dirPath: string,
  opts?: RestrictPermissionsOptions,
): Promise<void> {
  return applyPermissions(dirPath, true, opts);
}

/**
 * Windows: true when a directory lists one access entry, the one that
 * `restrictDirPermissions` just granted. `/inheritance:r` keeps entries another
 * program set on the directory itself, and new files inherit those too.
 */
export async function hasSingleAccessEntry(dirPath: string): Promise<boolean> {
  try {
    const { stdout } = await icaclsBounded(() =>
      getExecFileAsync()('icacls', [dirPath], { windowsHide: true, timeout: ICACLS_TIMEOUT_MS }),
    );
    // `<path> <account>:(OI)(CI)(F)`, then one line for each further entry.
    return stdout.replace(dirPath, '').match(/\S:\(/g)?.length === 1;
  } catch {
    return false;
  }
}

function windowsAccountName(): string | undefined {
  const rawEnv = process.env['USERNAME'] || process.env['USER'];
  let username = rawEnv && rawEnv.trim().length > 0 ? rawEnv.trim() : undefined;
  if (!username) {
    try {
      const info = getUserInfo()();
      const osUser = info.username?.trim();
      if (osUser && osUser !== 'unknown') {
        username = osUser;
      } else if (info.homedir) {
        const homeBase = info.homedir
          .replace(/[\\/]+$/, '')
          .split(/[\\/]/)
          .pop()
          ?.trim();
        username = homeBase || osUser;
      } else {
        username = osUser;
      }
    } catch {
      username = undefined;
    }
  }
  if (!username || /[\0\r\n:]/.test(username)) return undefined;
  const domain = process.env['USERDOMAIN']?.trim();
  if (
    domain &&
    !/[\0\r\n:\\/@]/.test(domain) &&
    !username.includes('\\') &&
    !username.includes('@')
  ) {
    return `${domain}\\${username}`;
  }
  return username;
}
