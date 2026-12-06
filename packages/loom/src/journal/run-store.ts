import { randomBytes } from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { LoomError } from '../errors.js';
import { readTextOrNull, writeFileAtomic } from '../fs-util.js';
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
      await fsp.appendFile(file, '\n', 'utf8');
    } catch {
      await fsp.truncate(file, Buffer.byteLength(text.slice(0, cut), 'utf8'));
    }
    return true;
  }

  async events(runId: string): Promise<LoomEvent[]> {
    const text = await readTextOrNull(path.join(this.runDir(runId), 'events.jsonl'));
    if (!text) return [];
    const out: LoomEvent[] = [];
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (!line.trim()) return;
      try {
        out.push(JSON.parse(line) as LoomEvent);
      } catch {
        // Only a torn LAST line (crash mid-append) is tolerated.
        if (i < lines.length - 2)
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
}

export function pipelineLabel(ref: LibraryRef | null, id: string): string {
  return ref ? `${ref.tier}:${ref.id}` : `inline:${id}`;
}
