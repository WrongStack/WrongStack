import * as fs from 'node:fs';
import * as os from 'node:os';

const mb = (bytes: number): string => `${Math.round(bytes / 1_048_576)} MB`;

/** For the ping answer. A ping must not fail because memory could not be read. */
export function daemonMemory(): { rss?: number; heapUsed?: number } {
  try {
    const { rss, heapUsed } = process.memoryUsage();
    return { rss, heapUsed };
  } catch {
    return {};
  }
}

function fileSize(file: string): string {
  try {
    return mb(fs.statSync(file).size);
  } catch {
    return 'none';
  }
}

/**
 * SQLite reports exhausted memory and failed disk access in three words, and
 * by the time anyone reads the log the daemon is gone. Put its state into the
 * message: clients already log it.
 */
export function describeStorageFailure(
  error: unknown,
  operation: string,
  databasePath: string | undefined,
): unknown {
  try {
    return describe(error, operation, databasePath);
  } catch {
    // With memory gone, collecting the details can fail too. Keep the error.
    return error;
  }
}

function describe(error: unknown, operation: string, databasePath: string | undefined): unknown {
  if (!(error instanceof Error)) return error;
  const code = String((error as { code?: unknown }).code ?? '');
  const isResourceFailure =
    /^SQLITE_(NOMEM|IOERR|FULL)/.test(code) ||
    /^(out of memory|disk I\/O error|database or disk is full)$/i.test(error.message);
  if (!isResourceFailure) return error;
  const errno =
    (error as { errno?: unknown; errcode?: unknown }).errno ??
    (error as { errcode?: unknown }).errcode;
  const memory = process.memoryUsage();
  const details = [
    `${operation} in kanban daemon pid ${process.pid}`,
    `up ${Math.round(process.uptime() / 60)} min`,
    `rss ${mb(memory.rss)}`,
    `peak rss ${mb(process.resourceUsage().maxRSS * 1024)}`,
    `heap ${mb(memory.heapUsed)}`,
    `free system memory ${mb(os.freemem())}`,
    ...(databasePath
      ? [`database ${fileSize(databasePath)}`, `wal ${fileSize(`${databasePath}-wal`)}`]
      : []),
    ...(code ? [code] : []),
    ...(errno !== undefined ? [`errno ${String(errno)}`] : []),
  ];
  const described = new Error(`${error.message} (${details.join(', ')})`, { cause: error });
  return code ? Object.assign(described, { code }) : described;
}
