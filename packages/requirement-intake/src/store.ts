/**
 * Requirements Intake — file-backed store.
 *
 * Layout (mirrors SpecStore conventions):
 *   baseDir/<id>.json        — one record per file
 *   baseDir/_index.json      — listing index
 *   baseDir/_idempotency.json — create-idempotency key map
 *
 * Safety properties:
 *  - Optimistic concurrency: every write must pass `expectedVersion`; a
 *    mismatch throws `IntakeConflictError` and nothing is overwritten.
 *  - Writes are serialized per file via `withFileLock` (exclusive-create
 *    lock file), which works within and across processes.
 *  - All file writes go through `atomicWrite` (temp + rename).
 *  - Records are never hard-deleted; archival is the soft-delete path.
 */
import { createHash, randomUUID } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import * as path from 'node:path';
import {
  atomicWrite,
  ensureDir,
  resolveWstackPaths,
  ulid,
  withFileLock,
} from '@wrongstack/core/utils';
import { type IntakeStatus, MAX_HISTORY_ENTRIES } from './constants.js';
import { IntakeConflictError, IntakeNotFoundError, IntakeValidationError } from './errors.js';
import type { ChangeHistoryEntry, RequirementIntakeRecord } from './types.js';

export interface IntakeIndexEntry {
  id: string;
  projectId: string;
  title: string;
  status: IntakeStatus;
  requestType: RequirementIntakeRecord['requestType'];
  priority: RequirementIntakeRecord['priority'];
  requestedBy: string;
  updatedAt: number;
  createdAt: number;
}

interface IntakeIndexFile {
  version: 1;
  entries: IntakeIndexEntry[];
}

interface IdempotencyFile {
  version: 1;
  entries: Record<string, { intakeId: string; createdAt: number }>;
}

export interface RequirementIntakeStoreOptions {
  /**
   * Directory where intake records are stored. Defaults to
   * `resolveWstackPaths({ projectRoot: process.cwd() }).projectRequirementIntakes`
   * (`~/.wrongstack/projects/<slug>/requirement-intakes`).
   */
  baseDir?: string | undefined;
  /** Cap on retained idempotency-key entries; oldest are pruned. Default 10_000. */
  maxIdempotencyEntries?: number | undefined;
  /** Timeout for acquiring the per-record write lock, in ms. Default 15_000. */
  lockTimeoutMs?: number | undefined;
}

export interface StoreUpdateOptions {
  /** Enforce optimistic concurrency. Undefined = unconditional write. */
  expectedVersion?: number | undefined;
  actorId?: string | undefined;
  actorType?: string | undefined;
  action?: string | undefined;
  fields?: string[] | undefined;
  from?: IntakeStatus | undefined;
  to?: IntakeStatus | undefined;
}

export interface StoreCreateResult {
  record: RequirementIntakeRecord;
  created: boolean;
  idempotent: boolean;
}

const INDEX_PATH = '_index.json';
const IDEMPOTENCY_PATH = '_idempotency.json';

function isIntakeMetadataFile(file: string): boolean {
  const lower = file.toLowerCase();
  return lower === INDEX_PATH || lower === IDEMPOTENCY_PATH;
}

function hashIdempotencyKey(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex');
}

function positiveIntegerOrDefault(value: number | undefined, fallback: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  const normalized = Math.floor(value);
  return Number.isSafeInteger(normalized) && normalized >= 1 ? normalized : fallback;
}

function indexEntryFor(record: RequirementIntakeRecord): IntakeIndexEntry {
  return {
    id: record.id,
    projectId: record.projectId,
    title: record.title,
    status: record.status,
    requestType: record.requestType,
    priority: record.priority,
    requestedBy: record.requestedBy,
    updatedAt: record.updatedAt,
    createdAt: record.createdAt,
  };
}

export class RequirementIntakeStore {
  private readonly baseDir: string;
  private readonly indexPath: string;
  private readonly idempotencyPath: string;
  private readonly maxIdempotencyEntries: number;
  private readonly lockTimeoutMs: number;

  constructor(options: RequirementIntakeStoreOptions) {
    this.baseDir =
      options.baseDir ??
      resolveWstackPaths({ projectRoot: process.cwd() }).projectRequirementIntakes;
    this.indexPath = path.join(this.baseDir, INDEX_PATH);
    this.idempotencyPath = path.join(this.baseDir, IDEMPOTENCY_PATH);
    this.maxIdempotencyEntries = positiveIntegerOrDefault(options.maxIdempotencyEntries, 10_000);
    this.lockTimeoutMs = positiveIntegerOrDefault(options.lockTimeoutMs, 15_000);
  }

  get directory(): string {
    return this.baseDir;
  }

  private recordPath(id: string): string {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
      throw new IntakeValidationError([
        {
          field: 'id',
          message: 'record id must contain only letters, numbers, underscores, or hyphens',
        },
      ]);
    }
    if ([INDEX_PATH, IDEMPOTENCY_PATH].includes(`${id}.json`.toLowerCase())) {
      throw new IntakeValidationError([
        { field: 'id', message: 'record id is reserved for intake store metadata' },
      ]);
    }
    return path.join(this.baseDir, `${id}.json`);
  }

  // -------------------------------------------------------------------------
  // Reads (lock-free — atomic writes make a torn read impossible)
  // -------------------------------------------------------------------------

  async load(id: string): Promise<RequirementIntakeRecord | null> {
    try {
      const raw = (await fsp.readFile(this.recordPath(id), 'utf8')).replace(/^\uFEFF/, '');
      return JSON.parse(raw) as RequirementIntakeRecord;
    } catch (error) {
      if (
        error instanceof IntakeValidationError ||
        (error as NodeJS.ErrnoException).code === 'ENOENT'
      ) {
        return null;
      }
      throw error;
    }
  }

  async exists(id: string): Promise<boolean> {
    try {
      await fsp.access(this.recordPath(id));
      return true;
    } catch {
      return false;
    }
  }

  /** List full records for a project, newest-updated first. */
  async list(
    projectId?: string | undefined,
    filter?: { statuses?: readonly IntakeStatus[] | undefined } | undefined,
  ): Promise<RequirementIntakeRecord[]> {
    const entries = await this.listIndex(projectId, filter);
    const records = await Promise.all(entries.map((entry) => this.load(entry.id)));
    return records.filter((record): record is RequirementIntakeRecord => record !== null);
  }

  /** Cheap listing via the index — no record file reads. */
  async listIndex(
    projectId?: string | undefined,
    filter?: { statuses?: readonly IntakeStatus[] | undefined } | undefined,
  ): Promise<IntakeIndexEntry[]> {
    const index = await this.readIndex();
    const statuses = filter?.statuses ? new Set(filter.statuses) : undefined;
    return index.entries
      .filter((entry) => projectId === undefined || entry.projectId === projectId)
      .filter((entry) => statuses === undefined || statuses.has(entry.status))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async findByIdempotencyKey(key: string): Promise<RequirementIntakeRecord | null> {
    const trimmed = key.trim();
    if (!trimmed) return null;
    const map = await this.readIdempotency();
    const entry = map.entries[hashIdempotencyKey(trimmed)];
    if (!entry) return null;
    return this.load(entry.intakeId);
  }

  // -------------------------------------------------------------------------
  // Writes (serialized per file)
  // -------------------------------------------------------------------------

  /**
   * Persist a new record. When `idempotencyKey` is given, a second create
   * with the same key returns the existing record instead of duplicating it.
   */
  async create(
    record: RequirementIntakeRecord,
    idempotencyKey?: string,
  ): Promise<StoreCreateResult> {
    // Reject metadata aliases before any directory or idempotency-map write.
    this.recordPath(record.id);
    await ensureDir(this.baseDir);

    if (idempotencyKey !== undefined && idempotencyKey.trim().length > 0) {
      const key = idempotencyKey.trim();
      return withFileLock(
        this.idempotencyPath,
        async () => {
          const existing = await this.findByIdempotencyKey(key);
          if (existing) {
            return { record: existing, created: false, idempotent: true };
          }
          const map = await this.readIdempotency();
          const digest = hashIdempotencyKey(key);
          map.entries[digest] = {
            intakeId: record.id,
            createdAt: record.createdAt,
          };
          await this.pruneIdempotency(map, digest);
          await atomicWrite(this.idempotencyPath, JSON.stringify(map, null, 2), { mode: 0o600 });
          const toWrite: RequirementIntakeRecord = { ...record, idempotencyKey: key };
          await this.writeRecord(toWrite);
          await this.updateIndexFor(toWrite);
          return { record: toWrite, created: true, idempotent: false };
        },
        { timeoutMs: this.lockTimeoutMs },
      );
    }

    await this.writeRecord(record);
    await this.updateIndexFor(record);
    return { record, created: true, idempotent: false };
  }

  /**
   * Read-modify-write with optimistic concurrency. `mutate` receives a
   * mutable copy; the store bumps `version`, refreshes `updatedAt`, appends
   * the history entry, and persists atomically under the record lock.
   */
  async update(
    id: string,
    options: StoreUpdateOptions,
    mutate: (record: RequirementIntakeRecord) => void | Promise<void>,
  ): Promise<RequirementIntakeRecord> {
    return withFileLock(
      this.recordPath(id),
      async () => {
        const current = await this.load(id);
        if (!current) throw new IntakeNotFoundError(id);

        if (options.expectedVersion !== undefined && current.version !== options.expectedVersion) {
          throw new IntakeConflictError(id, options.expectedVersion, current.version);
        }

        const next: RequirementIntakeRecord = structuredClone(current);
        await mutate(next);

        next.id = current.id;
        next.version = current.version + 1;
        next.updatedAt = Date.now();
        this.appendHistory(next, options);

        await this.writeRecord(next);
        await this.updateIndexFor(next);
        return next;
      },
      { timeoutMs: this.lockTimeoutMs },
    );
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  private async writeRecord(record: RequirementIntakeRecord): Promise<void> {
    await atomicWrite(this.recordPath(record.id), JSON.stringify(record, null, 2), { mode: 0o600 });
  }

  private appendHistory(record: RequirementIntakeRecord, options: StoreUpdateOptions): void {
    const entry: ChangeHistoryEntry = {
      at: Date.now(),
      actor: options.actorId,
      actorType: options.actorType,
      action: options.action ?? 'updated',
      fields: options.fields,
      from: options.from,
      to: options.to,
    };
    record.history.push(entry);
    if (record.history.length > MAX_HISTORY_ENTRIES) {
      record.history = record.history.slice(record.history.length - MAX_HISTORY_ENTRIES);
    }
  }

  /** Present while the index may lag a durable record (see updateIndexFor). */
  private get staleMarkerPath(): string {
    return `${this.indexPath}.stale`;
  }

  private async readStaleMarker(): Promise<string | null> {
    try {
      return await fsp.readFile(this.staleMarkerPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      return 'unreadable';
    }
  }

  private async readIndex(): Promise<IntakeIndexFile> {
    try {
      if ((await this.readStaleMarker()) !== null) throw new SyntaxError('index marked stale');
      const raw = await fsp.readFile(this.indexPath, 'utf8');
      const parsed = JSON.parse(raw) as IntakeIndexFile;
      if (parsed?.version === 1 && Array.isArray(parsed.entries)) return parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !(error instanceof SyntaxError)) {
        throw error;
      }
    }
    // A missing or damaged index must not hide durable records. A later write
    // persists this recovered view under the index lock.
    let files: string[];
    try {
      files = await fsp.readdir(this.baseDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, entries: [] };
      throw error;
    }
    const entries: IntakeIndexEntry[] = [];
    for (const file of files) {
      if (isIntakeMetadataFile(file) || !file.endsWith('.json')) continue;
      const id = file.slice(0, -'.json'.length);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;
      let record: RequirementIntakeRecord | null;
      try {
        record = JSON.parse(
          (await fsp.readFile(path.join(this.baseDir, file), 'utf8')).replace(/^\uFEFF/, ''),
        ) as RequirementIntakeRecord | null;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (record?.id !== id) throw new Error(`Invalid requirement intake record: ${file}`);
      entries.push(indexEntryFor(record));
    }
    return { version: 1, entries };
  }

  private async updateIndexFor(record: RequirementIntakeRecord): Promise<void> {
    try {
      await this.updateIndexLocked(record);
    } catch (error) {
      // The record is already durable but the index was not updated (lock not
      // acquired, index unreadable). Mark it stale so reads rebuild from the
      // record files: deleting it here, outside the lock, would race the holder,
      // who can write its own (stale) index back afterwards.
      await atomicWrite(this.staleMarkerPath, randomUUID(), { mode: 0o600 }).catch(() => undefined);
      throw error;
    }
  }

  private async updateIndexLocked(record: RequirementIntakeRecord): Promise<void> {
    return withFileLock(
      this.indexPath,
      async () => {
        const marker = await this.readStaleMarker();
        const index = await this.readIndex();
        const entry = indexEntryFor(record);
        const position = index.entries.findIndex((candidate) => candidate.id === record.id);
        if (position >= 0) {
          index.entries[position] = entry;
        } else {
          index.entries.push(entry);
        }
        try {
          await atomicWrite(this.indexPath, JSON.stringify(index, null, 2), { mode: 0o600 });
        } catch (error) {
          // The record is already durable. Do not leave a valid but stale
          // index that can hide it from status-filtered listings; a missing
          // index is rebuilt from the record files on the next read.
          try {
            await fsp.unlink(this.indexPath);
          } catch {
            // Best effort: preserve the original index-write failure.
          }
          throw error;
        }
        // The index now holds a view rebuilt from the records; clear the marker
        // unless another failure renewed it meanwhile.
        if (marker !== null && (await this.readStaleMarker()) === marker) {
          await fsp.unlink(this.staleMarkerPath).catch(() => undefined);
        }
      },
      { timeoutMs: this.lockTimeoutMs },
    );
  }

  private async readIdempotency(): Promise<IdempotencyFile> {
    let raw: string;
    try {
      raw = await fsp.readFile(this.idempotencyPath, 'utf8');
    } catch (error) {
      // A missing map must not hide durable keys, as with the index: rebuild it
      // from the record files (an empty or absent directory yields no entries).
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return this.recoverIdempotency();
      throw error;
    }

    let parsed: Partial<IdempotencyFile> | null;
    try {
      parsed = JSON.parse(raw) as Partial<IdempotencyFile> | null;
    } catch (error) {
      if (error instanceof SyntaxError) return this.recoverIdempotency();
      throw error;
    }
    if (
      parsed?.version !== 1 ||
      !parsed.entries ||
      typeof parsed.entries !== 'object' ||
      Array.isArray(parsed.entries)
    ) {
      return this.recoverIdempotency();
    }
    return parsed as IdempotencyFile;
  }

  /** Rebuild a lost/corrupt idempotency index from its durable record files. */
  private async recoverIdempotency(): Promise<IdempotencyFile> {
    let files: string[];
    try {
      files = await fsp.readdir(this.baseDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, entries: {} };
      throw error;
    }

    const entries: IdempotencyFile['entries'] = {};
    for (const file of files) {
      if (isIntakeMetadataFile(file) || !file.endsWith('.json')) continue;
      const id = file.slice(0, -'.json'.length);
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) continue;
      let record: RequirementIntakeRecord;
      try {
        record = JSON.parse(
          (await fsp.readFile(path.join(this.baseDir, file), 'utf8')).replace(/^\uFEFF/, ''),
        ) as RequirementIntakeRecord;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (record?.id !== id) throw new Error(`Invalid requirement intake record: ${file}`);
      const key = record.idempotencyKey;
      if (typeof key !== 'string' || key.trim().length === 0) continue;
      const digest = hashIdempotencyKey(key.trim());
      const existing = entries[digest];
      if (
        !existing ||
        record.createdAt > existing.createdAt ||
        (record.createdAt === existing.createdAt && record.id > existing.intakeId)
      ) {
        entries[digest] = { intakeId: record.id, createdAt: record.createdAt };
      }
    }
    const recovered = { version: 1 as const, entries };
    await this.pruneIdempotency(recovered);
    return recovered;
  }

  private async pruneIdempotency(map: IdempotencyFile, pinnedKey?: string): Promise<void> {
    const entries = Object.entries(map.entries);
    if (entries.length <= this.maxIdempotencyEntries) return;
    const keep = new Set<string>();
    let remainingSlots = this.maxIdempotencyEntries;
    if (pinnedKey !== undefined && Object.hasOwn(map.entries, pinnedKey)) {
      keep.add(pinnedKey);
      remainingSlots = Math.max(0, remainingSlots - 1);
    }
    const candidates = entries
      .filter(([key]) => !keep.has(key))
      .sort((a, b) => a[1].createdAt - b[1].createdAt);
    if (remainingSlots > 0) {
      for (const [key] of candidates.slice(Math.max(0, candidates.length - remainingSlots))) {
        keep.add(key);
      }
    }
    for (const key of Object.keys(map.entries)) {
      if (!keep.has(key)) delete map.entries[key];
    }
  }
}

/** Generate a store-compatible record id (`reqi_<ulid>`). */
export function newIntakeId(): string {
  return `reqi_${ulid()}`;
}
