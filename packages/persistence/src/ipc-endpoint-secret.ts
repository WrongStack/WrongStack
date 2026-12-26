/**
 * A per-OS-user secret mixed into every project daemon's IPC endpoint name.
 *
 * The endpoint names were `sha256(project path)` — fully predictable. On
 * Windows a named pipe lives in one machine-wide namespace, so another local
 * user who knew (or guessed) a project path could create the pipe first with a
 * permissive DACL; this user's WrongStack clients then connected to *their*
 * server and exchanged mailbox, index, chronicle and kanban traffic with it —
 * crafted replies included (H-9, security-check 2026-09-26). On Unix the
 * `0o700` directory protects a server's bind (G1), but a client still connected
 * into a directory someone else created first.
 *
 * With the secret in the name, nobody else can compute it: a squatter can
 * still create a directory (the owner then refuses to bind — a denial of
 * service, as before) but can no longer be the thing this user connects to.
 *
 * Invariant this must keep: every process of one OS user derives the SAME
 * name for a project, or the single-owner election splits into two daemons.
 * So the secret is located through `os.userInfo().homedir` — the passwd entry /
 * Windows profile — not `$HOME`, `%USERPROFILE%` or `WRONGSTACK_HOME`, which
 * tests and hosts override per process and `buildChildEnv` filters.
 *
 * @module ipc-endpoint-secret
 */

import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const SECRET_RE = /^[0-9a-f]{64}$/;

/** Test seam: where the secret lives. */
export const _ipcEndpointSecretOps = {
  file: (): string => path.join(os.userInfo().homedir, '.wrongstack', 'ipc-endpoint.secret'),
};

let cached: { file: string; secret: string | null } | undefined;

/**
 * The secret in `file`; `null` when there is none (absent or not a secret);
 * `undefined` when it could not be read right now (EMFILE, EBUSY from a
 * scanner). Only the first two are answers worth remembering: caching a
 * transient failure as "no secret" pinned this process to the public name
 * while every other process used the private one.
 */
function readSecret(file: string): string | null | undefined {
  try {
    const text = fs.readFileSync(file, 'utf8').trim();
    return SECRET_RE.test(text) ? text : readSecretAgain(file);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'ENOENT' ? null : undefined;
  }
}

/**
 * A second look through another call before the file counts as corrupt, because
 * a corrupt secret is replaced. Replacing a good one cuts every running process
 * off from its daemons: they keep the old name, new daemons take the new one.
 * Two of our own tests did that to the developer's sessions by faking
 * `readFileSync`.
 */
function readSecretAgain(file: string): string | null {
  const fd = fs.openSync(file, 'r');
  try {
    const bytes = Buffer.alloc(128);
    const text = bytes.toString('utf8', 0, fs.readSync(fd, bytes, 0, bytes.length, 0)).trim();
    return SECRET_RE.test(text) ? text : null;
  } finally {
    fs.closeSync(fd);
  }
}

const PERMANENT_CREATE_CODES = new Set(['EACCES', 'EPERM', 'EROFS', 'ENOENT', 'ENOTDIR', 'EISDIR']);

/** Bound for the synchronous ACL call on the create path. */
const IPC_SECRET_ICACLS_TIMEOUT_MS = 10_000;

/**
 * Windows: drop inherited ACEs and grant the current user alone, so an
 * unrelated local account cannot read this state.
 *
 * `mode: 0o600`/`0o700` at create only sets the read-only bit on Windows, so
 * without this the secret inherits its parent's ACEs. The secret exists so
 * another local user cannot compute the endpoint name; leaving it readable by
 * them would defeat exactly that. Explicit ACEs on the parent (a sandbox
 * group granted `(RX)` directly, not by inheritance) survive an
 * inheritance-only reset on the child, which is why the directory is reset
 * too. Synchronous because `createSecret` is (it runs on the startup path),
 * and best-effort: an environment without `icacls`, or a sandboxed daemon
 * running as another identity, must still get a usable secret.
 */
function restrictOwnerOnlySync(target: string, isDir: boolean): void {
  if (process.platform !== 'win32') return;
  try {
    const user = process.env['USERNAME'] ?? os.userInfo().username;
    const systemRoot = process.env['SystemRoot'] ?? process.env['windir'];
    if (!user || !systemRoot) return;
    const grant = isDir ? `${user}:(OI)(CI)(F)` : `${user}:(F)`;
    execFileSync(
      path.join(systemRoot, 'System32', 'icacls.exe'),
      [target, '/inheritance:r', '/grant:r', grant],
      {
        env: { SystemRoot: systemRoot },
        windowsHide: true,
        stdio: 'ignore',
        timeout: IPC_SECRET_ICACLS_TIMEOUT_MS,
      },
    );
  } catch {
    // Best effort: the mode-restricted parent directory remains the first line of defence.
  }
}

const REPAIR_STALE_MS = 10_000;

/**
 * Put `tmp` in the place of a corrupt or empty secret, so this user is not left
 * with the predictable public name for good. One process at a time: two that
 * replaced the file after each other would each keep their own secret. `false`
 * when another process is at it; the caller then reads again.
 */
function replaceCorrupt(tmp: string, file: string): boolean {
  const lock = `${file}.repair`;
  try {
    fs.mkdirSync(lock);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    try {
      // Its owner died; the next attempt can take it.
      if (Date.now() - fs.statSync(lock).mtimeMs > REPAIR_STALE_MS) fs.rmdirSync(lock);
    } catch {
      // Released meanwhile.
    }
    return false;
  }
  try {
    if (readSecret(file) === null) fs.renameSync(tmp, file);
    return true;
  } finally {
    fs.rmdirSync(lock);
  }
}

/**
 * Create the secret once, race-free across processes: write a private temp
 * file, then hard-link it into place. `link` fails with EEXIST when another
 * process won, and everyone reads the winner's file — a plain write or rename
 * could leave two processes holding different secrets for a moment, which is
 * exactly a split election.
 */
function createSecret(file: string): string | null | undefined {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // The mkdir is a no-op when the directory exists, so force the owner-only
    // mode: an inherited wider mode would undo the file ACL below.
    try {
      fs.chmodSync(path.dirname(file), 0o700);
    } catch {
      // Filesystems that reject chmod keep the ACL as the boundary.
    }
    restrictOwnerOnlySync(path.dirname(file), true);
    const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      try {
        fs.writeFileSync(fd, `${randomBytes(32).toString('hex')}\n`);
      } finally {
        fs.closeSync(fd);
      }
      try {
        fs.linkSync(tmp, file);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
        if (readSecret(file) === null && !replaceCorrupt(tmp, file)) return undefined;
      }
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  } catch (err) {
    // Unwritable home (sandbox, read-only profile): fall through to a read,
    // which returns null when nothing is there. Transient errors (EBUSY,
    // EMFILE, ENOSPC, EIO) return undefined unless a concurrent peer wrote a
    // valid secret first.
    const existing = readSecret(file);
    if (existing !== null) return existing;
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    return code !== undefined && PERMANENT_CREATE_CODES.has(code) ? null : undefined;
  }
  // The file now exists (created here, or linked by a winner); make it owner-only
  // on Windows after the hard link so both paths are covered.
  restrictOwnerOnlySync(file, false);
  return readSecret(file);
}

/** The secret, or `null` when the home directory cannot hold one. */
export function ipcEndpointSecret(): string | null {
  let file: string;
  try {
    file = _ipcEndpointSecretOps.file();
  } catch {
    // `os.userInfo()` throws for a uid with no passwd entry (some containers).
    return null;
  }
  if (cached?.file === file) return cached.secret;
  let secret = readSecret(file);
  if (secret === null) secret = createSecret(file);
  // "Unreadable right now" is not "no secret": callers memoize the endpoint
  // (a daemon computes it once at start), so falling back to the public name
  // on a transient EMFILE/EBUSY would bind or dial a different endpoint than
  // every other process for its whole life — a split election. Retry briefly.
  for (let attempt = 0; secret === undefined && attempt < TRANSIENT_RETRIES; attempt++) {
    Atomics.wait(retrySleep, 0, 0, TRANSIENT_RETRY_MS);
    secret = readSecret(file);
    if (secret === null) secret = createSecret(file);
  }
  if (secret !== undefined) cached = { file, secret };
  return secret ?? null;
}

const TRANSIENT_RETRIES = 8;
const TRANSIENT_RETRY_MS = 25;
const retrySleep = new Int32Array(new SharedArrayBuffer(4));

/**
 * The name component for a project daemon endpoint: `publicKey` (the existing
 * 24-hex per-project key) keyed by this user's secret, same length and
 * alphabet. Without a secret it returns `publicKey` unchanged — the previous
 * naming — so a process that cannot write its home still finds a daemon
 * started the same way.
 */
export function privateEndpointKey(publicKey: string): string {
  const secret = ipcEndpointSecret();
  if (secret === null) return publicKey;
  return createHash('sha256').update(`${secret}\0${publicKey}`).digest('hex').slice(0, 24);
}

/**
 * Tests only: run the create step against `file` directly. A process that
 * lost the race reaches it with the winner's file already in place, and must
 * come back with the winner's secret — not overwrite it with its own.
 */
export function __createIpcEndpointSecretForTests(file: string): string | null {
  return createSecret(file) ?? null;
}

/** Tests only: forget the cached secret. */
export function __resetIpcEndpointSecretForTests(): void {
  cached = undefined;
}
