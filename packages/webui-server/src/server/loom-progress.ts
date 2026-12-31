import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import type { LoomEvent } from '@wrongstack/loom';
import { LOOM_SNAPSHOT_MAX_PROGRESS, type LoomProgressLine } from '@wrongstack/webui-protocol';

const MAX_READ = 512 * 1024;
const MAX_FRAME = 40;

interface Tail {
  file: string;
  node: string;
  attempt: number;
  /** Byte offset already consumed from `file`. */
  offset: number;
  /** The incomplete final line, held until its newline arrives. */
  partial: string;
  /** Absolute byte offset where `partial` begins. */
  partialStart: number;
  /** Journal seq of the `node.spawned` event that started this attempt. */
  order: number;
  /** Decodes UTF-8 split across read boundaries without replacement characters. */
  decoder: StringDecoder;
  /** The node/run finished; read everything left, then forget the tail. */
  done: boolean;
}

type OpenNode = { outputFile?: string | undefined; node: string; attempt: number } | null;

export type ProgressBroadcast = (message: { type: string; payload: unknown }) => void;

/**
 * Follows the stream-json file of the node a run is executing now. Reads are
 * bounded, UTF-8 safe, and serialised so a snapshot, a node hand-off and a live
 * drain cannot move the same cursor underneath one another.
 */
export class LoomProgressTailer {
  private readonly tails = new Map<string, Tail>();
  private work: Promise<unknown> = Promise.resolve();

  constructor(private readonly broadcast: ProgressBroadcast) {}

  has(runId: string): boolean {
    return this.tails.has(runId);
  }

  stop(): void {
    this.tails.clear();
  }

  private withLock<T>(work: () => Promise<T>): Promise<T> {
    const run = this.work.then(work, work);
    this.work = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private inside(dir: string, file: string): boolean {
    const resolvedDir = path.resolve(dir);
    const resolvedFile = path.resolve(file);
    const base = resolvedDir.endsWith(path.sep) ? resolvedDir : `${resolvedDir}${path.sep}`;
    return process.platform === 'win32'
      ? resolvedFile.toLowerCase().startsWith(base.toLowerCase())
      : resolvedFile.startsWith(base);
  }

  private async summaries(
    text: string,
    node: string,
    attempt: number,
    baseOffset: number,
    order: number,
  ): Promise<LoomProgressLine[]> {
    const { summarizeProgress } = await import('@wrongstack/loom');
    const out: LoomProgressLine[] = [];
    let lineStart = baseOffset;
    for (const raw of text.split('\n')) {
      const seq = lineStart;
      lineStart += Buffer.byteLength(raw, 'utf8') + 1;
      const line = raw.trim();
      if (!line.startsWith('{')) continue;
      let event: Record<string, unknown>;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
        event = parsed as Record<string, unknown>;
      } catch {
        continue;
      }
      const at = typeof event['at'] === 'string' ? event['at'] : new Date().toISOString();
      for (const summary of summarizeProgress(event)) {
        out.push({
          at,
          seq,
          order,
          node,
          attempt,
          kind: summary.kind,
          text: summary.text,
          ...(summary.name ? { name: summary.name } : {}),
          ...(summary.ok !== undefined ? { ok: summary.ok } : {}),
        });
      }
    }
    return out;
  }

  private ensure(runId: string, dir: string, open: OpenNode, order: number): void {
    if (!open?.outputFile || !this.inside(dir, open.outputFile)) return;
    if (this.tails.has(runId)) return;
    this.tails.set(runId, {
      file: open.outputFile,
      node: open.node,
      attempt: open.attempt,
      offset: 0,
      partial: '',
      partialStart: 0,
      order,
      decoder: new StringDecoder('utf8'),
      done: false,
    });
  }

  /**
   * The running node's recent progress for a snapshot. It seeds a missing live
   * cursor at byte zero (so a host that started late still streams every line)
   * but never moves an existing one.
   */
  async snapshot(
    runId: string,
    dir: string,
    open: OpenNode,
    order: number,
  ): Promise<LoomProgressLine[]> {
    const file = open?.outputFile;
    if (!open || !file || !this.inside(dir, file)) return [];
    return this.withLock(async () => {
      this.ensure(runId, dir, open, order);
      const stat = await fsp.stat(file).catch(() => null);
      if (!stat) return [];
      const start = Math.max(0, stat.size - MAX_READ);
      const handle = await fsp.open(file, 'r');
      try {
        const length = stat.size - start;
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, start);
        // Drop a possibly split first line in bytes, before decoding: a leading
        // continuation byte would otherwise become U+FFFD and shift every seq.
        const dropBytes = start > 0 ? buffer.indexOf(0x0a) + 1 : 0;
        const decoded = new StringDecoder('utf8').end(buffer.subarray(Math.max(0, dropBytes)));
        const end = decoded.lastIndexOf('\n');
        const complete = end >= 0 ? decoded.slice(0, end) : '';
        return (
          await this.summaries(
            complete,
            open.node,
            open.attempt,
            start + Math.max(0, dropBytes),
            order,
          )
        ).slice(-LOOM_SNAPSHOT_MAX_PROGRESS);
      } finally {
        await handle.close();
      }
    });
  }

  /** Update the cursor from a journal event. */
  observe(runId: string, dir: string, event: LoomEvent): Promise<void> {
    return this.withLock(async () => {
      if (event.type === 'node.spawned') {
        if (!this.inside(dir, event.outputFile)) return;
        const current = this.tails.get(runId);
        if (
          current &&
          current.file === event.outputFile &&
          current.node === event.node &&
          current.attempt === event.attempt
        ) {
          return;
        }
        // A finished node may have more than one bounded read pending; drain it
        // fully before the next node's file replaces its cursor.
        if (current) await this.drain(runId);
        for (let i = 0; i < 64; i += 1) {
          const pending = this.tails.get(runId);
          if (!pending) break;
          await this.drain(runId);
          const after = this.tails.get(runId);
          if (!after) break;
          const stat = await fsp.stat(after.file).catch(() => null);
          if (!stat || after.offset >= stat.size) break;
        }
        this.tails.set(runId, {
          file: event.outputFile,
          node: event.node,
          attempt: event.attempt,
          offset: 0,
          partial: '',
          partialStart: 0,
          order: event.seq,
          decoder: new StringDecoder('utf8'),
          done: false,
        });
        return;
      }
      if (event.type === 'node.finished') {
        const tail = this.tails.get(runId);
        if (tail && tail.node === event.node && tail.attempt === event.result.attempt) {
          tail.done = true;
        }
      } else if (event.type === 'run.finished') {
        const tail = this.tails.get(runId);
        if (tail) tail.done = true;
      }
    });
  }

  /** Read what the active node wrote since the last tick; one frame per tick. */
  tail(runId: string): Promise<void> {
    return this.withLock(() => this.drain(runId));
  }

  private async drain(runId: string): Promise<void> {
    const tail = this.tails.get(runId);
    if (!tail) return;
    const stat = await fsp.stat(tail.file).catch(() => null);
    if (stat && stat.size > tail.offset) {
      const handle = await fsp.open(tail.file, 'r');
      try {
        const length = Math.min(stat.size - tail.offset, MAX_READ);
        const buffer = Buffer.alloc(length);
        const readStart = tail.offset;
        await handle.read(buffer, 0, length, tail.offset);
        tail.offset += length;
        const text = tail.partial + tail.decoder.write(buffer);
        const baseOffset = tail.partial ? tail.partialStart : readStart;
        const end = text.lastIndexOf('\n');
        const complete = end >= 0 ? text.slice(0, end) : '';
        if (end >= 0) {
          tail.partialStart = baseOffset + Buffer.byteLength(text.slice(0, end + 1), 'utf8');
          tail.partial = text.slice(end + 1);
        } else {
          tail.partialStart = baseOffset;
          tail.partial = text;
        }
        // A malformed, unterminated line must not grow without bound.
        if (tail.partial.length > 64 * 1024) {
          tail.partial = tail.partial.slice(-64 * 1024);
          tail.partialStart = Math.max(0, tail.offset - Buffer.byteLength(tail.partial, 'utf8'));
        }
        const lines = (
          await this.summaries(complete, tail.node, tail.attempt, baseOffset, tail.order)
        ).slice(-MAX_FRAME);
        if (lines.length) this.broadcast({ type: 'loom.run.progress', payload: { runId, lines } });
      } finally {
        await handle.close();
      }
    }
    if (tail.done) {
      // A bounded read may leave a finished node with more output; keep the
      // tail until the file is fully consumed so its last lines still arrive.
      const latest = await fsp.stat(tail.file).catch(() => null);
      if (!latest || tail.offset >= latest.size) this.tails.delete(runId);
    }
  }
}
