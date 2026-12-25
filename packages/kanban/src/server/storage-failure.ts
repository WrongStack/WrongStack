import * as fs from 'node:fs';
import * as os from 'node:os';

const mb = (bytes: number): string => `${Math.round(bytes / 1_048_576)} MB`;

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
export function describeStorageFailure(error: unknown, databasePath: string | undefined): unknown {
  if (!(error instanceof Error)) return error;
  const code = String((error as { code?: unknown }).code ?? '');
  const isResourceFailure =
    /^SQLITE_(NOMEM|IOERR|FULL)/.test(code) ||
    /^(out of memory|disk I\/O error|database or disk is full)$/i.test(error.message);
  if (!isResourceFailure) return error;
  const memory = process.memoryUsage();
  const details = [
    `kanban daemon pid ${process.pid}`,
    `up ${Math.round(process.uptime() / 60)} min`,
    `rss ${mb(memory.rss)}`,
    `peak rss ${mb(process.resourceUsage().maxRSS * 1024)}`,
    `heap ${mb(memory.heapUsed)}`,
    `free system memory ${mb(os.freemem())}`,
    ...(databasePath
      ? [`database ${fileSize(databasePath)}`, `wal ${fileSize(`${databasePath}-wal`)}`]
      : []),
    ...(code ? [code] : []),
  ];
  const described = new Error(`${error.message} (${details.join(', ')})`, { cause: error });
  return code ? Object.assign(described, { code }) : described;
}
