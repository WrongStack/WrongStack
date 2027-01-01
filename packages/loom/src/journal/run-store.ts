import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { LoomError } from '../errors.js';
import { readTextOrNull, writeFileAtomic } from '../fs-util.js';
import { acquireLease, isProcessAlive, readLeaseOwner } from '../locks/pid-lease.js';
import type { LibraryRef } from '../types.js';
import type { LoomEvent, RunMeta } from './events.js';

/**
 * One directory per run under `<projectState>/loom/runs/<runId>/`:
 *   run.json        metadata, including the exact pipeline text that runs
 *   events.jsonl    append-only journal; the run state is a replay of it
 *   nodes/          per-attempt artefacts (child output, system prompt, schema)
 *   .lock           pid lease of the engine driving the run
 */
export type RunControl = 'cancel' | 'pause';

export class RunStore {
  constructor(readonly root: string) {}

  static newRunId(now = new Date()): string {
    const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
    return `lr_${stamp}_${randomBytes(3).toString('hex')}`;
  }

  runDir(runId: string): string {
    if (!/^lr_[0-9]{14}_[0-9a-f]{6}$/.test(runId))
      throw new LoomError('not-found', `Invalid run id '${runId}'`);
    return path.join(this.root, runId);
  }

  nodeFile(runId: string, node: string, attempt: number, suffix: string): string {
    return path.join(this.runDir(runId), 'nodes', `${node}.${attempt}.${suffix}`);
  }

  lockFile(runId: string): string {
    return path.join(this.runDir(runId), '.lock');
  }

  /**
   * A request to whichever process drives the run (`cancel` or `pause`).
   * The driver polls it, so a run driven by `serve`, a terminal or a WebUI
   * child can be stopped from anywhere without killing that process.
   */
  controlFile(runId: string): string {
    return path.join(this.runDir(runId), 'control.json');
  }

  async requestControl(runId: string, action: RunControl): Promise<void> {
    await writeFileAtomic(
      this.controlFile(runId),
      `${JSON.stringify({ action, at: new Date().toISOString() })}\n`,
    );
  }

  async readControl(runId: string): Promise<RunControl | null> {
    const text = await readTextOrNull(this.controlFile(runId));
    if (!text) return null;
    try {
      const action = (JSON.parse(text) as { action?: unknown }).action;
      return action === 'cancel' || action === 'pause' ? action : null;
    } catch {
      return null;
    }
  }

  async clearControl(runId: string): Promise<void> {
    await fsp.rm(this.controlFile(runId), { force: true });
  }

  async create(meta: RunMeta): Promise<void> {
    const dir = this.runDir(meta.runId);
    await fsp.mkdir(path.join(dir, 'nodes'), { recursive: true });
    await writeFileAtomic(path.join(dir, 'run.json'), `${JSON.stringify(meta, null, 2)}\n`);
  }

  async readMeta(runId: string): Promise<RunMeta> {
    const text = await readTextOrNull(path.join(this.runDir(runId), 'run.json'));
    if (text === null) throw new LoomError('not-found', `No run '${runId}'`);
    return JSON.parse(text) as RunMeta;
  }

  async updateMeta(runId: string, patch: Partial<RunMeta>): Promise<RunMeta> {
    const meta = { ...(await this.readMeta(runId)), ...patch, updatedAt: new Date().toISOString() };
    await writeFileAtomic(
      path.join(this.runDir(runId), 'run.json'),
      `${JSON.stringify(meta, null, 2)}\n`,
    );
    return meta;
  }

  async append(runId: string, event: LoomEvent): Promise<void> {
    await fsp.appendFile(
      path.join(this.runDir(runId), 'events.jsonl'),
      `${JSON.stringify(event)}\n`,
      'utf8',
    );
  }

  /**
   * Drop a torn final line (a crash mid-append) so the next append starts on a
   * line of its own instead of merging into the fragment.
   */
  async repairTail(runId: string): Promise<boolean> {
    const file = path.join(this.runDir(runId), 'events.jsonl');
    const text = await readTextOrNull(file);
    if (!text || text.endsWith('\n')) return false;
    const cut = text.lastIndexOf('\n') + 1;
    const tail = text.slice(cut);
    try {
      JSON.parse(tail);
    } catch {
      await fsp.truncate(file, Buffer.byteLength(text.slice(0, cut), 'utf8'));
      return true;
    }
    await fsp.appendFile(file, '\n', 'utf8');
    return true;
  }

  async events(runId: string): Promise<LoomEvent[]> {
    const text = await readTextOrNull(path.join(this.runDir(runId), 'events.jsonl'));
    if (!text) return [];
    const out: LoomEvent[] = [];
    const hasTrailingNewline = text.endsWith('\n');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      try {
        out.push(JSON.parse(line) as LoomEvent);
      } catch {
        // Only a torn LAST line (crash mid-append, no trailing newline) is tolerated.
        if (hasTrailingNewline || i < lines.length - 1)
          throw new LoomError('parse', `Corrupt journal line ${i + 1} in run ${runId}`);
      }
    });
    return out;
  }

  async list(): Promise<RunMeta[]> {
    const entries = await fsp.readdir(this.root).catch(() => [] as string[]);
    const out: RunMeta[] = [];
    for (const name of entries
      .filter((n) => n.startsWith('lr_'))
      .sort()
      .reverse()) {
      try {
        out.push(await this.readMeta(name));
      } catch {
        // A run directory without metadata is an aborted create; skip it.
      }
    }
    return out;
  }

  private active(meta: RunMeta): boolean {
    return meta.status === 'running' || meta.status === 'waiting';
  }

  /** A live driver holds the run's lease; stop it first, never prune underneath it. */
  private async live(meta: RunMeta): Promise<boolean> {
    const owner = await readLeaseOwner(this.lockFile(meta.runId)).catch(() => null);
    return owner !== null && isProcessAlive(owner.pid);
  }

  /** True when any ancestor run is active (`running` / `waiting`) or holds a live lease. */
  private async hasActiveAncestor(
    meta: RunMeta,
    byId?: ReadonlyMap<string, RunMeta>,
  ): Promise<boolean> {
    const seen = new Set<string>([meta.runId]);
    let parentId = meta.parent?.runId;
    for (let depth = 0; depth < 32 && parentId; depth++) {
      if (seen.has(parentId)) return false;
      seen.add(parentId);
      const parent = byId ? byId.get(parentId) : await this.readMeta(parentId).catch(() => null);
      if (!parent) return false;
      if (this.active(parent) || (await this.live(parent))) return true;
      parentId = parent.parent?.runId;
    }
    return false;
  }

  /**
   * Which settled runs a prune would remove. `before` is an epoch-ms cutoff on
   * `updatedAt`; `keep` preserves the newest otherwise-eligible runs. Active,
   * leased, or child-of-active runs are always kept.
   */
  async prunePlan(options: RunPruneOptions): Promise<RunPrunePlan> {
    const metas = await this.list();
    if (!Number.isFinite(options.before) || !Number.isFinite(options.keep)) {
      return { remove: [], kept: metas };
    }
    const keep = Math.max(0, Math.trunc(options.keep));
    const byId = new Map(metas.map((m) => [m.runId, m]));
    const eligible: RunMeta[] = [];
    const kept: RunMeta[] = [];
    for (const meta of metas) {
      const at = Date.parse(meta.updatedAt);
      if (this.active(meta) || !Number.isFinite(at) || at > options.before) {
        kept.push(meta);
        continue;
      }
      if ((await this.live(meta)) || (await this.hasActiveAncestor(meta, byId))) {
        kept.push(meta);
        continue;
      }
      eligible.push(meta);
    }
    const remove = eligible.slice(keep);
    return { remove, kept: [...kept, ...eligible.slice(0, keep)] };
  }

  /**
   * Remove the runs {@link prunePlan} names, or exactly `planned` when a caller
   * already showed that plan to a person. Each candidate is fenced with the same
   * exclusive lease a driver takes: a busy lease keeps the run, and holding it
   * while the journal is re-read and removed means a retry cannot start between
   * the liveness check and the delete.
   */
  async prune(options: RunPruneOptions, planned?: readonly string[]): Promise<RunPruneResult> {
    if (!Number.isFinite(options.before) || !Number.isFinite(options.keep)) {
      return { removed: [], failed: [] };
    }
    const runIds = planned ?? (await this.prunePlan(options)).remove.map((meta) => meta.runId);
    const removed: RunMeta[] = [];
    const failed: { runId: string; reason: string }[] = [];
    for (const runId of runIds) {
      let release: (() => Promise<void>) | undefined;
      try {
        release = await acquireLease(this.lockFile(runId), `loom-prune:${process.pid}`);
      } catch {
        failed.push({ runId, reason: 'a process holds the run lease' });
        continue;
      }
      try {
        const meta = await this.readMeta(runId).catch(() => null);
        if (!meta) {
          // A concurrent prune got there first; do not leave the lease's empty dir behind.
          await fsp.rm(this.runDir(runId), { recursive: true, force: true }).catch(() => undefined);
          continue;
        }
        if (this.active(meta)) {
          failed.push({ runId, reason: 'became active' });
          continue;
        }
        if (await this.hasActiveAncestor(meta)) {
          failed.push({ runId, reason: 'parent run is active' });
          continue;
        }
        const at = Date.parse(meta.updatedAt);
        if (!Number.isFinite(at) || !Number.isFinite(options.before) || at > options.before) {
          failed.push({ runId, reason: 'updated after the cutoff' });
          continue;
        }
        await fsp.rm(this.runDir(runId), { recursive: true, force: true });
        removed.push(meta);
      } catch (err) {
        failed.push({ runId, reason: (err as Error).message });
      } finally {
        // The directory is gone after a successful remove; a failed unlink is harmless.
        await release?.().catch(() => undefined);
      }
    }
    return { removed, failed };
  }
}

export interface RunPruneOptions {
  /** Only runs last updated at or before this epoch-ms instant are eligible. */
  before: number;
  /** Keep the newest N otherwise-eligible runs (default in the CLI: 20). */
  keep: number;
}

export interface RunPrunePlan {
  remove: RunMeta[];
  /** Runs the plan protects: still active, leased, recent, or within `keep`. */
  kept: RunMeta[];
}

export interface RunPruneResult {
  removed: RunMeta[];
  failed: { runId: string; reason: string }[];
}

export function pipelineLabel(ref: LibraryRef | null, id: string): string {
  return ref ? `${ref.tier}:${ref.id}` : `inline:${id}`;
}
