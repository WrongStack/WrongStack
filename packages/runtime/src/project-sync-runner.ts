import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toErrorMessage } from '@wrongstack/core/utils';

/**
 * Opt-in startup ownership of the encrypted project-state exchange runner
 * (ADR-61e8d248 §3). The verified runner in `scripts/project-state.mjs` stays
 * the single implementation; this module starts it as a managed child when —
 * and only when — the trusted binding explicitly sets `autoStart: true`.
 * Exactly one runner per checkout: the ownership lock lives in the project's
 * ignored `.wrongstack/state/sync/` and a dead owner's lock is taken over.
 * Secrets are never read, written or logged here; the child inherits the
 * vault-injected environment.
 */

const RUNNER_LOCK = 'runner.lock';
const RUNNER_STATUS = 'runner-status.json';
const RUNNER_LOG = 'runner.log';
const RUNNER_LOG_MAX_BYTES = 1024 * 1024;
const MAX_BINDING_BYTES = 65536;

export interface ProjectSyncRunnerHandle {
  /** Stops the child (if owned) and releases the ownership lock. Idempotent. */
  stop(): void;
  readonly owned: boolean;
}

export interface ProjectSyncRunnerLogger {
  info(message: string): void;
  warn(message: string): void;
}

interface BindingLike {
  enabled?: unknown;
  autoStart?: unknown;
  root?: unknown;
}

async function readAutoStartBinding(bindingPath: string, projectRoot: string): Promise<boolean> {
  let raw: string;
  try {
    const stat = await fs.stat(bindingPath);
    if (!stat.isFile() || stat.size > MAX_BINDING_BYTES) return false;
    raw = await fs.readFile(bindingPath, 'utf8');
  } catch {
    return false;
  }
  let binding: BindingLike;
  try {
    binding = JSON.parse(raw) as BindingLike;
  } catch {
    return false;
  }
  if (binding.enabled !== true || binding.autoStart !== true) return false;
  return (
    typeof binding.root === 'string' && path.resolve(binding.root) === path.resolve(projectRoot)
  );
}

/** A lock naming a dead owner is stale and may be taken over. */
async function pidAlive(pid: number): Promise<boolean> {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as { code?: string }).code !== 'ESRCH';
  }
}

async function ensureSyncDir(projectRoot: string): Promise<string> {
  const dir = path.join(projectRoot, '.wrongstack', 'state', 'sync');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  return dir;
}

async function acquireOwnership(dir: string): Promise<boolean> {
  const lockPath = path.join(dir, RUNNER_LOCK);
  const ownerStamp = JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await fs.writeFile(lockPath, ownerStamp, { flag: 'wx', mode: 0o600 });
      return true;
    } catch (error) {
      if ((error as { code?: string }).code !== 'EEXIST') return false;
    }
    // An existing lock belongs to another runner while its pid is alive.
    let owner: { pid?: unknown } | undefined;
    try {
      owner = JSON.parse(await fs.readFile(lockPath, 'utf8')) as { pid?: unknown };
    } catch {
      /* unreadable lock: treat as foreign */
    }
    if (owner && typeof owner.pid === 'number' && (await pidAlive(owner.pid))) return false;
    await fs.unlink(lockPath).catch(() => undefined);
  }
  return false;
}

async function releaseOwnership(dir: string): Promise<void> {
  const lockPath = path.join(dir, RUNNER_LOCK);
  try {
    const owner = JSON.parse(await fs.readFile(lockPath, 'utf8')) as { pid?: unknown };
    if (owner.pid !== process.pid) return;
    await fs.unlink(lockPath);
    await fs.unlink(path.join(dir, RUNNER_STATUS)).catch(() => undefined);
  } catch {
    /* nothing to release */
  }
}

export function defaultRunnerScript(): string {
  // packages/runtime/dist → repo root. Tests inject an explicit path instead.
  return path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..',
    '..',
    '..',
    'scripts',
    'project-state.mjs',
  );
}

export async function startProjectSyncRunner(input: {
  projectRoot: string;
  env?: NodeJS.ProcessEnv;
  logger?: ProjectSyncRunnerLogger | undefined;
  scriptPath?: string | undefined;
  now?: () => Date;
}): Promise<ProjectSyncRunnerHandle | undefined> {
  const env = input.env ?? process.env;
  const bindingPath = env['WRONGSTACK_EXCHANGE'];
  if (!bindingPath || !path.isAbsolute(bindingPath)) return undefined;
  if (!(await readAutoStartBinding(bindingPath, input.projectRoot))) return undefined;

  const logger = input.logger;
  const startedAt = (input.now ?? (() => new Date()))().toISOString();
  // Everything below is guarded: an opted-in boot must never be taken down by
  // a filesystem rejection here (ADR-61e8d248 §3 single-owner startup).
  let dir: string | undefined;
  try {
    dir = await ensureSyncDir(input.projectRoot);
    if (!(await acquireOwnership(dir))) return undefined;
    // A const capture carries the string narrowing into the stop() closure.
    const syncDir = dir;

    const script = input.scriptPath ?? defaultRunnerScript();
    const logPath = path.join(dir, RUNNER_LOG);
    // Keep the runner log bounded: one startup may follow months of watch cycles.
    const logStat = await fs.stat(logPath).catch(() => undefined);
    if (logStat && logStat.size > RUNNER_LOG_MAX_BYTES) await fs.truncate(logPath, 0);
    const logHandle = await fs.open(logPath, 'a', 0o600);
    let child: ChildProcess;
    try {
      child = spawn(process.execPath, [script, 'exchange', 'watch'], {
        cwd: input.projectRoot,
        env: { ...env, WRONGSTACK_RUNNER_OWNER: String(process.pid) },
        stdio: ['ignore', logHandle.fd, logHandle.fd],
        windowsHide: true,
      });
    } finally {
      await logHandle.close().catch(() => undefined);
    }

    await fs
      .writeFile(
        path.join(dir, RUNNER_STATUS),
        JSON.stringify({ running: true, pid: child.pid, startedAt }),
        // This process owns the lock, so a file already here is what a crashed
        // owner left: keeping it reported the new runner as stopped.
        { mode: 0o600 },
      )
      .catch(() => undefined);
    logger?.info(`Project sync runner started (pid ${child.pid ?? '?'})`);

    let stopped = false;
    return {
      owned: true,
      stop() {
        if (stopped) return;
        stopped = true;
        child.kill();
        void releaseOwnership(syncDir);
      },
    };
  } catch (error) {
    if (dir) await releaseOwnership(dir);
    logger?.warn(`Project sync runner failed to start: ${toErrorMessage(error)}`);
    return undefined;
  }
}

/** Read-only snapshot for surfaces: a stale status names a dead owner. */
export async function readProjectSyncRunnerStatus(projectRoot: string): Promise<
  | {
      running: boolean;
      pid?: number | undefined;
      startedAt?: string | undefined;
      autoStart: boolean;
    }
  | undefined
> {
  const env = process.env;
  const bindingPath = env['WRONGSTACK_EXCHANGE'];
  const autoStart = bindingPath ? await readAutoStartBinding(bindingPath, projectRoot) : false;
  const dir = path.join(projectRoot, '.wrongstack', 'state', 'sync');
  const raw = await fs.readFile(path.join(dir, RUNNER_STATUS), 'utf8').catch(() => undefined);
  if (!raw) return autoStart ? { running: false, autoStart } : undefined;
  try {
    const status = JSON.parse(raw) as { running?: unknown; pid?: unknown; startedAt?: unknown };
    const alive =
      status.running === true && typeof status.pid === 'number' && (await pidAlive(status.pid));
    return {
      running: alive,
      pid: typeof status.pid === 'number' ? status.pid : undefined,
      startedAt: typeof status.startedAt === 'string' ? status.startedAt : undefined,
      autoStart,
    };
  } catch {
    return autoStart ? { running: false, autoStart } : undefined;
  }
}

/** Non-secret snapshot of the trusted binding for surfaces. Policy carries no keys. */
export interface ProjectSyncBindingSummary {
  bound: boolean;
  autoStart: boolean;
  intervalMinutes?: number | undefined;
  repository?: string | undefined;
  channelId?: string | undefined;
  replicaId?: string | undefined;
  accountId?: number | undefined;
}

async function loadTrustedBinding(
  projectRoot: string,
): Promise<{ bindingPath: string; binding: Record<string, unknown> } | undefined> {
  const bindingPath = process.env['WRONGSTACK_EXCHANGE'];
  if (!bindingPath || !path.isAbsolute(bindingPath)) return undefined;
  const stat = await fs.stat(bindingPath).catch(() => undefined);
  if (!stat?.isFile() || stat.size > MAX_BINDING_BYTES) return undefined;
  let binding: Record<string, unknown>;
  try {
    binding = JSON.parse(await fs.readFile(bindingPath, 'utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  // The enabled gate stands on its own: a disabled binding is never trusted,
  // even when its root matches. Folding it into the root re-check below let a
  // matching root bypass it (F1), so readProjectSyncBinding reported a disabled
  // binding as bound/autoStart while readAutoStartBinding correctly saw it off.
  if (binding['enabled'] !== true) return undefined;
  if (
    typeof binding['root'] !== 'string' ||
    path.resolve(binding['root']) !== path.resolve(projectRoot)
  )
    return undefined;
  return { bindingPath, binding };
}

function bindingSummary(binding: Record<string, unknown>): ProjectSyncBindingSummary {
  const policy = (binding['policy'] ?? {}) as Record<string, unknown>;
  return {
    bound: true,
    autoStart: binding['autoStart'] === true,
    intervalMinutes:
      typeof binding['intervalMinutes'] === 'number' ? binding['intervalMinutes'] : undefined,
    repository: typeof policy['repository'] === 'string' ? policy['repository'] : undefined,
    channelId: typeof policy['channel'] === 'string' ? policy['channel'] : undefined,
    replicaId: typeof binding['replicaId'] === 'string' ? binding['replicaId'] : undefined,
    accountId: typeof binding['accountId'] === 'number' ? binding['accountId'] : undefined,
  };
}

export async function readProjectSyncBinding(
  projectRoot: string,
): Promise<ProjectSyncBindingSummary> {
  const loaded = await loadTrustedBinding(projectRoot);
  if (!loaded) return { bound: false, autoStart: false };
  return bindingSummary(loaded.binding);
}

/**
 * Persist the user's explicit scheduling decision (ADR-61e8d248 §3) into the
 * trusted binding. Only the two top-level schedule fields change; policy,
 * membership and signatures are untouched. The schedule toggle in settings is
 * the separate approval the decision requires.
 */
export async function writeProjectSyncSchedule(
  projectRoot: string,
  schedule: { autoStart: boolean; intervalMinutes?: number | undefined },
): Promise<ProjectSyncBindingSummary> {
  const loaded = await loadTrustedBinding(projectRoot);
  if (!loaded) throw new Error('No trusted exchange binding is configured for this project');
  if (
    schedule.intervalMinutes !== undefined &&
    (!Number.isSafeInteger(schedule.intervalMinutes) ||
      schedule.intervalMinutes < 5 ||
      schedule.intervalMinutes > 1440)
  )
    throw new Error('intervalMinutes must be between 5 and 1440');
  const { bindingPath, binding } = loaded;
  binding['autoStart'] = schedule.autoStart;
  if (schedule.intervalMinutes === undefined) delete binding['intervalMinutes'];
  else binding['intervalMinutes'] = schedule.intervalMinutes;
  const staged = `${bindingPath}.schedule-${process.pid}-${randomBytes(4).toString('hex')}.tmp`;
  await fs.writeFile(staged, `${JSON.stringify(binding, null, 2)}\n`, 'utf8');
  await fs.rename(staged, bindingPath);
  return bindingSummary(binding);
}
