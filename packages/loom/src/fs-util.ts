import { createHash, randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { waitForLease } from './locks/pid-lease.js';

const queues = new Map<string, Promise<unknown>>();

function fileKey(file: string): string {
  const resolved = path.resolve(file);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Run `fn` once every earlier call for the same file and purpose in this process
 * has settled. Read-modify-write stores use it so two concurrent updates do not
 * both read the old file and drop each other's change.
 */
export function serializeFile<T>(purpose: string, file: string, fn: () => Promise<T>): Promise<T> {
  const key = `${purpose}|${fileKey(file)}`;
  const next = (queues.get(key) ?? Promise.resolve()).then(fn, fn);
  const tail = next.catch(() => undefined);
  queues.set(key, tail);
  void tail.then(() => {
    if (queues.get(key) === tail) queues.delete(key);
  });
  return next;
}

/**
 * Read-modify-write of a file shared by several processes (each `wstack loom`
 * verb, the WebUI's included, is its own process): serialized in this process,
 * and across processes by a lease on `<file>.lock`, so no update is lost.
 */
export function updateFileExclusive<T>(file: string, fn: () => Promise<T>): Promise<T> {
  return serializeFile('update', file, async () => {
    const release = await waitForLease(`${file}.lock`, `loom-update:${process.pid}`, undefined, {
      pollMs: 25,
    });
    try {
      return await fn();
    } finally {
      await release();
    }
  });
}

const RENAME_RETRY_MS = 2_000;

/**
 * Windows refuses to replace a file while another process has it open, and the
 * WebUI reads run files all the time. Such a read lasts milliseconds: retry.
 */
async function renameOver(from: string, to: string): Promise<void> {
  const deadline = Date.now() + RENAME_RETRY_MS;
  for (let delay = 2; ; delay = Math.min(delay * 2, 50)) {
    try {
      return await fsp.rename(from, to);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      const busy = process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(code);
      if (!busy || Date.now() >= deadline) throw err;
    }
    // Jitter, so a reader on a fixed rhythm is not met at the same point each time.
    await new Promise((resolve) => setTimeout(resolve, delay * (0.5 + Math.random())));
  }
}

/**
 * Write via a sibling temp file and rename, so readers never see a torn file.
 * Writes to one file run one at a time, in call order: two renames at once fail
 * with EPERM on Windows, and the content of the latest call must land last.
 */
export function writeFileAtomic(file: string, content: string): Promise<void> {
  return serializeFile('write', file, async () => {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
    await fsp.writeFile(tmp, content, { encoding: 'utf8', mode: 0o600 });
    try {
      await renameOver(tmp, file);
    } catch (err) {
      await fsp.unlink(tmp).catch(() => undefined);
      throw err;
    }
  });
}

export async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await fsp.readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}

export function contentHash(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.keys(value as object)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${stableStringify((value as Record<string, unknown>)[key])}`,
      );
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}
