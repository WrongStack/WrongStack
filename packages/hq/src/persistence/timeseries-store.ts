/**
 * Time-bucketed cost + activity samples for HQ trend charts.
 *
 * Split out of `hq/persistence.ts`; see that module for the shared design
 * constraints.
 *
 * @module hq/persistence/timeseries-store
 */
import { statSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { restrictFilePermissions, SECRET_FILE_MODE } from '@wrongstack/core/security';
import { atomicWrite, withFileLock } from '@wrongstack/core/utils';
import { BestEffortLatestQueue } from '../write-queues.js';
import { countNonEmptyLines, readJsonlLines } from './jsonl-io.js';

export interface HqTimeseriesSample {
  /** Bucket start (epoch ms, floored to the bucket width). */
  ts: number;
  /** Total cost (USD) accumulated in this bucket. */
  costUsd: number;
  /** Total input tokens in this bucket. */
  inputTokens: number;
  /** Total output tokens in this bucket. */
  outputTokens: number;
  /** Number of tool executions in this bucket. */
  toolCalls: number;
  /** Snapshot of active agents at bucket close (last-write per bucket). */
  activeAgents?: number;
  /** Per-dimension cost/token breakdowns for richer trend charts. */
  byModel?: Record<string, HqTimeseriesBreakdownEntry>;
  byProvider?: Record<string, HqTimeseriesBreakdownEntry>;
  /**
   * Cost, tokens and tool calls per project and per reporting machine, so the
   * dashboard can chart one machine or one project. Buckets written before
   * these existed carry none.
   */
  byProject?: Record<string, HqTimeseriesBreakdownEntry>;
  byMachine?: Record<string, HqTimeseriesBreakdownEntry>;
}

/**
 * One row of a per-dimension breakdown inside a {@link HqTimeseriesSample}
 * (e.g. the cost + tokens attributed to a single model or provider within the
 * bucket). Sums of these across a dimension equal the bucket's totals when
 * every cost signal carried that dimension.
 */
export interface HqTimeseriesBreakdownEntry {
  costUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheRead?: number | undefined;
  cacheWrite?: number | undefined;
  /** Tool executions; carried by the project and machine breakdowns. */
  toolCalls?: number | undefined;
}

export interface HqTimeseriesStoreOptions {
  dataDir: string;
  /** Bucket width in ms. Default 5 minutes. */
  bucketMs?: number;
  /** How many buckets to retain. Default 2016 (1 week of 5-min buckets). */
  maxBuckets?: number;
}

/**
 * Time-bucketed cost + activity samples for trend charts. Each {@link record}
 * call folds a cost/tool signal into the current bucket; {@link flush} writes
 * the accumulated buckets to `timeseries.jsonl` (append under lock) and prunes
 * to `maxBuckets`.
 *
 * The store keeps an in-memory ring of buckets for cheap reads; {@link load}
 * rehydrates them on boot.
 */
export class HqTimeseriesStore {
  private readonly filePath: string;
  private readonly bucketMs: number;
  private readonly maxBuckets: number;
  private readonly buckets = new Map<number, HqTimeseriesSample>();
  private readonly dirtyVersions = new Map<number, number>();
  private readonly writer: BestEffortLatestQueue<{
    samples: HqTimeseriesSample[];
    versions: Map<number, number>;
  }>;
  private nextDirtyVersion = 0;
  private diskLineCount: number | undefined;
  private loaded = false;
  private loadPromise: Promise<void> | undefined;
  /** Whether the active timeseries file has been owner-only hardened (reset on compaction). */
  private hardened = false;

  constructor(opts: HqTimeseriesStoreOptions) {
    this.filePath = path.join(opts.dataDir, 'timeseries.jsonl');
    this.bucketMs =
      typeof opts.bucketMs === 'number' && Number.isFinite(opts.bucketMs) && opts.bucketMs > 0
        ? Math.floor(opts.bucketMs)
        : 5 * 60 * 1000;
    this.maxBuckets =
      typeof opts.maxBuckets === 'number' &&
      Number.isFinite(opts.maxBuckets) &&
      opts.maxBuckets >= 1
        ? Math.floor(opts.maxBuckets)
        : 2016;
    this.writer = new BestEffortLatestQueue((snapshot) => this.flushInternal(snapshot));
  }

  private bucketStart(ts: number): number {
    return Math.floor(ts / this.bucketMs) * this.bucketMs;
  }

  /** Fold a cost/tool signal into the current bucket. Best-effort. */
  record(signal: {
    ts?: number;
    costUsd?: number;
    inputTokens?: number;
    outputTokens?: number;
    toolCalls?: number;
    activeAgents?: number;
    /** When present, this signal is also attributed to a model dimension. */
    model?: string;
    /** When present, this signal is also attributed to a provider dimension. */
    provider?: string;
    cacheRead?: number;
    cacheWrite?: number;
    /** When present, this signal is also attributed to its project. */
    projectId?: string;
    /** When present, this signal is also attributed to the reporting machine's key. */
    machineKey?: string;
  }): void {
    const rawTs = signal.ts ?? Date.now();
    if (!Number.isFinite(rawTs)) return;
    const start = this.bucketStart(rawTs);
    let bucket = this.buckets.get(start);
    if (!bucket) {
      bucket = { ts: start, costUsd: 0, inputTokens: 0, outputTokens: 0, toolCalls: 0 };
      this.buckets.set(start, bucket);
    }
    const costUsd =
      typeof signal.costUsd === 'number' && Number.isFinite(signal.costUsd)
        ? signal.costUsd
        : undefined;
    const inputTokens =
      typeof signal.inputTokens === 'number' && Number.isFinite(signal.inputTokens)
        ? signal.inputTokens
        : undefined;
    const outputTokens =
      typeof signal.outputTokens === 'number' && Number.isFinite(signal.outputTokens)
        ? signal.outputTokens
        : undefined;
    const toolCalls =
      typeof signal.toolCalls === 'number' && Number.isFinite(signal.toolCalls)
        ? signal.toolCalls
        : undefined;
    const activeAgents =
      typeof signal.activeAgents === 'number' && Number.isFinite(signal.activeAgents)
        ? signal.activeAgents
        : undefined;
    const cacheRead =
      typeof signal.cacheRead === 'number' && Number.isFinite(signal.cacheRead)
        ? signal.cacheRead
        : undefined;
    const cacheWrite =
      typeof signal.cacheWrite === 'number' && Number.isFinite(signal.cacheWrite)
        ? signal.cacheWrite
        : undefined;
    if (costUsd !== undefined) bucket.costUsd += costUsd;
    if (inputTokens !== undefined) bucket.inputTokens += inputTokens;
    if (outputTokens !== undefined) bucket.outputTokens += outputTokens;
    if (toolCalls !== undefined) bucket.toolCalls += toolCalls;
    if (activeAgents !== undefined) bucket.activeAgents = activeAgents;
    // Attribute this cost signal to its model / provider dimension when known,
    // so trend charts can break spend down without scraping the event log.
    if (signal.model !== undefined || signal.provider !== undefined) {
      const entry: HqTimeseriesBreakdownEntry = {
        costUsd: costUsd ?? 0,
        inputTokens: inputTokens ?? 0,
        outputTokens: outputTokens ?? 0,
        ...(cacheRead !== undefined ? { cacheRead } : {}),
        ...(cacheWrite !== undefined ? { cacheWrite } : {}),
      };
      if (signal.model !== undefined) {
        bucket.byModel = foldBreakdown(bucket.byModel, signal.model, entry);
      }
      if (signal.provider !== undefined) {
        bucket.byProvider = foldBreakdown(bucket.byProvider, signal.provider, entry);
      }
    }
    if (signal.projectId !== undefined || signal.machineKey !== undefined) {
      const entry: HqTimeseriesBreakdownEntry = {
        costUsd: costUsd ?? 0,
        inputTokens: inputTokens ?? 0,
        outputTokens: outputTokens ?? 0,
        ...(toolCalls !== undefined ? { toolCalls } : {}),
      };
      if (signal.projectId !== undefined) {
        bucket.byProject = foldBreakdown(bucket.byProject, signal.projectId, entry);
      }
      if (signal.machineKey !== undefined) {
        bucket.byMachine = foldBreakdown(bucket.byMachine, signal.machineKey, entry);
      }
    }
    this.dirtyVersions.set(start, ++this.nextDirtyVersion);
    // Prune in-memory buckets beyond retention so a long-lived HQ doesn't
    // accumulate unbounded history. Keep the most-recent maxBuckets.
    this.pruneBuckets({ dropDirty: true });
  }

  /**
   * Drop the oldest buckets beyond `maxBuckets`.
   *
   * `dropDirty` also forgets the pending flush version for an evicted bucket —
   * correct when the eviction happens on the record path (the bucket is gone,
   * so there is nothing left to write). The load path leaves `dirtyVersions`
   * alone because it has not produced any.
   */
  private pruneBuckets(opts: { dropDirty?: boolean } = {}): void {
    if (this.buckets.size <= this.maxBuckets) return;
    const sorted = Array.from(this.buckets.keys()).sort((a, b) => a - b);
    while (this.buckets.size > this.maxBuckets && sorted.length > 0) {
      const oldest = sorted.shift();
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
      if (opts.dropDirty) this.dirtyVersions.delete(oldest);
    }
  }

  /**
   * Persist accumulated buckets to disk (append under lock), prune to maxBuckets.
   *
   * Note: this dispatcher coalesces — if `flush()` is called multiple times
   * before the previous flush settles, only the most-recent snapshot is
   * written. The dropped snapshots came from the same in-memory `buckets`
   * map, so their data is folded into the surviving snapshot rather than
   * lost. Callers that need every intermediate window on disk should use a
   * BestEffortBatchQueue instead of BestEffortLatestQueue here.
   */
  flush(): void {
    if (this.dirtyVersions.size === 0) return;
    const versions = new Map(this.dirtyVersions);
    for (const [timestamp, version] of versions) {
      if (this.buckets.has(timestamp)) continue;
      versions.delete(timestamp);
      if (this.dirtyVersions.get(timestamp) === version) this.dirtyVersions.delete(timestamp);
    }
    const samples = Array.from(versions.keys())
      .map((timestamp) => this.buckets.get(timestamp))
      .filter((sample): sample is HqTimeseriesSample => sample !== undefined)
      .map(cloneTimeseriesSample)
      .sort((a, b) => a.ts - b.ts);
    if (samples.length === 0) return;
    this.writer.enqueue({ samples, versions });
  }

  /** Resolves once all queued flushes have settled. For tests. */
  async drain(): Promise<void> {
    await this.writer.drain();
  }

  private async flushInternal(snapshot: {
    samples: HqTimeseriesSample[];
    versions: Map<number, number>;
  }): Promise<void> {
    const lines = snapshot.samples.map((bucket) => JSON.stringify(bucket)).join('\n') + '\n';
    await withFileLock(this.filePath, async () => {
      this.diskLineCount ??= await countNonEmptyLines(this.filePath);
      await fs.appendFile(this.filePath, lines, { encoding: 'utf8', mode: SECRET_FILE_MODE });
      // F24 (WS-045 class, F20 sibling): on Windows `mode: 0o600` is a no-op, so
      // this append-only timeseries log — per-project/machine cost telemetry —
      // stayed readable by other local accounts wherever inheritance was not
      // already owner-only. Compaction rewrites via atomicWrite (which hardens),
      // but the common append path did not. Harden once per active file,
      // best-effort (warned, never thrown); no per-flush icacls spawn.
      if (!this.hardened) {
        this.hardened = true;
        await restrictFilePermissions(this.filePath, { label: 'hq-timeseries' });
      }
      this.diskLineCount += snapshot.samples.length;
      const compactAt = Math.max(this.maxBuckets + 1, this.maxBuckets * 4);
      if (this.diskLineCount >= compactAt) {
        if (!this.loaded) {
          await this.load();
        }
        // Compaction REWRITES the log from the in-memory map, so it may only
        // run when that map faithfully represents the file. A fault that is
        // still active leaves a PREFIX here even after the re-load above, and
        // writing that over the log would destroy every bucket past the failure
        // — silently and permanently. Stand down instead: the append is already
        // durable, `diskLineCount` stays above the threshold so a later flush
        // compacts once rehydration genuinely succeeds, and the log may grow in
        // the meantime. Growing is recoverable; losing history is not.
        if (!this.loaded) return;
        this.pruneBuckets({ dropDirty: true });
        const retained = Array.from(this.buckets.values())
          .map(cloneTimeseriesSample)
          .sort((a, b) => a.ts - b.ts);
        await atomicWrite(
          this.filePath,
          retained.map((bucket) => JSON.stringify(bucket)).join('\n') + '\n',
          { mode: 0o600 },
        );
        this.diskLineCount = retained.length;
        // Compaction replaced the file; harden the new one on the next flush.
        this.hardened = false;
      }
    });
    for (const [timestamp, version] of snapshot.versions) {
      if (this.dirtyVersions.get(timestamp) === version) this.dirtyVersions.delete(timestamp);
    }
    // Prune in-memory buckets beyond retention.
    this.pruneBuckets();
  }

  /**
   * Spend since `sinceMs`, from the in-memory buckets (synchronous, for the
   * alert tick). Breakdown keys are client data, so they go into Maps, never
   * object properties.
   */
  spendSince(sinceMs: number): {
    totalUsd: number;
    byProject: Map<string, number>;
    byMachine: Map<string, number>;
  } {
    const byProject = new Map<string, number>();
    const byMachine = new Map<string, number>();
    let totalUsd = 0;
    const add = (
      into: Map<string, number>,
      breakdown: Record<string, HqTimeseriesBreakdownEntry> | undefined,
    ): void => {
      if (breakdown === undefined) return;
      for (const [key, entry] of Object.entries(breakdown)) {
        if (Number.isFinite(entry?.costUsd)) into.set(key, (into.get(key) ?? 0) + entry.costUsd);
      }
    };
    for (const bucket of this.buckets.values()) {
      if (bucket.ts < sinceMs) continue;
      if (Number.isFinite(bucket.costUsd)) totalUsd += bucket.costUsd;
      add(byProject, bucket.byProject);
      add(byMachine, bucket.byMachine);
    }
    return { totalUsd, byProject, byMachine };
  }

  /** Read buckets within `[since, now]`, oldest-first. */
  async read(sinceMs?: number): Promise<HqTimeseriesSample[]> {
    // Prefer in-memory (always most current); supplement from disk on first call.
    if (!this.loaded && this.buckets.size === 0) await this.load();
    const since = sinceMs ?? 0;
    return Array.from(this.buckets.values())
      .filter((b) => b.ts >= since)
      .sort((a, b) => a.ts - b.ts);
  }

  /** Rehydrate buckets from disk (deduped, latest-per-bucket wins). */
  async load(): Promise<void> {
    if (this.loaded) return;
    this.loadPromise ??= this.loadInternal();
    try {
      await this.loadPromise;
    } finally {
      // A load that did NOT complete leaves its promise settled with the map
      // still incomplete, and `??=` would re-await that same settled promise on
      // every later call — the file would never be re-read and the map would
      // stay partial for the life of the process. Drop the memo so the next
      // call retries against a healed filesystem.
      if (!this.loaded) this.loadPromise = undefined;
    }
  }

  private async loadInternal(): Promise<void> {
    // Streamed, not `readFile(…, 'utf8')`. Two reasons, and the second one bit:
    //  1. The whole file would be resident as one string plus its split parts,
    //     for a store that only ever keeps `maxBuckets` samples.
    //  2. Node caps a single string at ~512 MB. This file had grown past that,
    //     so the read threw ERR_STRING_TOO_LONG — which the catch below turned
    //     into `diskLineCount = 0`, and compaction only fires once
    //     `diskLineCount` crosses a threshold. Too big to read meant too big to
    //     compact, so it grew forever and HQ silently lost all trend history on
    //     every restart. Streaming removes the ceiling that started it.
    let lineCount = 0;
    try {
      for await (const line of readJsonlLines(this.filePath)) {
        lineCount++;
        try {
          const sample = JSON.parse(line) as HqTimeseriesSample;
          // Last-write-wins per bucket from file, preserving any in-memory dirty updates.
          if (!this.dirtyVersions.has(sample.ts)) {
            this.buckets.set(sample.ts, sample);
          }
        } catch {
          /* skip malformed */
        }
        // Bound the working set during the scan itself: an oversized file must
        // not cost more than a healthy one just because it is being read.
        if (this.buckets.size > this.maxBuckets * 2) this.pruneBuckets();
      }
    } catch {
      // Missing/unreadable file. `lineCount` reflects whatever was consumed, so
      // a partial read still leaves compaction armed rather than disabled.
      this.diskLineCount = lineCount;
      // `loaded` is claimed ONLY when the file genuinely holds nothing to
      // rehydrate — absent, or zero bytes. A read that stopped PART WAY
      // through leaves `buckets` holding only a prefix, and compaction writes
      // the file it keeps from exactly that map: claiming "loaded" there let
      // `flushInternal` rewrite the whole file from a partial map and destroy
      // every bucket past the failure. Staying unloaded keeps the store honest
      // (and, via the `load()` reset, retryable) until a read reaches EOF.
      if (fileByteLength(this.filePath) === 0) this.loaded = true;
      return;
    }
    this.diskLineCount = lineCount;
    this.loaded = true;
    // Prune to retention.
    this.pruneBuckets();
  }
}

/**
 * Size of `filePath` in bytes, or 0 when it cannot be stat'd at all (missing,
 * or a path we cannot inspect). A zero here means there is provably nothing on
 * disk to rehydrate, which is the only case where a failed load may still be
 * treated as a completed one.
 */
function fileByteLength(filePath: string): number {
  try {
    return statSync(filePath).size;
  } catch {
    return 0;
  }
}

function cloneTimeseriesSample(sample: HqTimeseriesSample): HqTimeseriesSample {
  return {
    ...sample,
    ...(sample.byModel
      ? {
          byModel: Object.fromEntries(
            Object.entries(sample.byModel).map(([key, value]) => [key, { ...value }]),
          ),
        }
      : {}),
    ...(sample.byProvider
      ? {
          byProvider: Object.fromEntries(
            Object.entries(sample.byProvider).map(([key, value]) => [key, { ...value }]),
          ),
        }
      : {}),
    ...(sample.byProject
      ? {
          byProject: Object.fromEntries(
            Object.entries(sample.byProject).map(([key, value]) => [key, { ...value }]),
          ),
        }
      : {}),
    ...(sample.byMachine
      ? {
          byMachine: Object.fromEntries(
            Object.entries(sample.byMachine).map(([key, value]) => [key, { ...value }]),
          ),
        }
      : {}),
  };
}

/**
 * The series as seen from one project or one machine: each bucket's totals
 * replaced by that key's breakdown (zero where it had no activity). The model,
 * provider and active-agent figures are fleet-wide, so they are dropped rather
 * than shown against a narrower total.
 */
export function scopeTimeseriesSamples(
  samples: readonly HqTimeseriesSample[],
  scope: { projectId?: string | undefined; machineKey?: string | undefined },
): HqTimeseriesSample[] {
  if (scope.projectId === undefined && scope.machineKey === undefined) return [...samples];
  return samples.map((sample) => {
    const entry =
      scope.projectId !== undefined
        ? ownEntry(sample.byProject, scope.projectId)
        : ownEntry(sample.byMachine, scope.machineKey as string);
    return {
      ts: sample.ts,
      costUsd: entry?.costUsd ?? 0,
      inputTokens: entry?.inputTokens ?? 0,
      outputTokens: entry?.outputTokens ?? 0,
      toolCalls: entry?.toolCalls ?? 0,
    };
  });
}

/**
 * Fold a breakdown entry into a per-dimension map (model or provider), summing
 * cost/token fields and merging cache counts. Returns a new map so the caller
 * can assign it back immutably.
 */
function foldBreakdown(
  map: Record<string, HqTimeseriesBreakdownEntry> | undefined,
  key: string,
  entry: HqTimeseriesBreakdownEntry,
): Record<string, HqTimeseriesBreakdownEntry> {
  // Keys come from clients (model names, project ids). Assigning `next[key]`
  // on a plain object turns a "__proto__" key into a prototype rewrite and the
  // figure vanishes; building from entries keeps every key as own data.
  const existing = ownEntry(map, key);
  let merged: HqTimeseriesBreakdownEntry;
  if (existing === undefined) {
    merged = { ...entry };
  } else {
    merged = {
      costUsd: existing.costUsd + entry.costUsd,
      inputTokens: existing.inputTokens + entry.inputTokens,
      outputTokens: existing.outputTokens + entry.outputTokens,
      cacheRead:
        existing.cacheRead !== undefined || entry.cacheRead !== undefined
          ? (existing.cacheRead ?? 0) + (entry.cacheRead ?? 0)
          : undefined,
      cacheWrite:
        existing.cacheWrite !== undefined || entry.cacheWrite !== undefined
          ? (existing.cacheWrite ?? 0) + (entry.cacheWrite ?? 0)
          : undefined,
      ...(existing.toolCalls !== undefined || entry.toolCalls !== undefined
        ? { toolCalls: (existing.toolCalls ?? 0) + (entry.toolCalls ?? 0) }
        : {}),
    };
  }
  return Object.fromEntries([
    ...Object.entries(map ?? {}).filter(([name]) => name !== key),
    [key, merged],
  ]);
}

/** A breakdown row only when the map really holds that key (never a prototype member). */
function ownEntry(
  map: Record<string, HqTimeseriesBreakdownEntry> | undefined,
  key: string,
): HqTimeseriesBreakdownEntry | undefined {
  return map !== undefined && Object.hasOwn(map, key) ? map[key] : undefined;
}
