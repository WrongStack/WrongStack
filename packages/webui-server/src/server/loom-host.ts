import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { closeSync, promises as fsp, openSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import {
  installedCliExecutable,
  isStandaloneBinary,
  resolveWstackPaths,
  standaloneMain,
} from '@wrongstack/core/utils';
import type { LoomEvent, PipelineDef, RunMeta } from '@wrongstack/loom';
import {
  LOOM_FRAME_MAX_STRING,
  LOOM_SNAPSHOT_MAX_EVENTS,
  type LoomApprovalView,
  type LoomEventView,
  type LoomGraph,
  type LoomLibraryEntry,
  type LoomPipelineView,
  type LoomRunSnapshot,
  type LoomRunSummary,
  type LoomState,
} from '@wrongstack/webui-protocol';
import { LoomProgressTailer } from './loom-progress.js';

/**
 * The WebUI side of Loom (design §8): a reader of the library and the run
 * journals, plus a launcher of `wstack loom` processes. It never writes a run
 * itself, so trust approval, leases, tool grants and recovery stay in the
 * CLI, and a run started here behaves like one started in a terminal.
 */

type LoomModule = typeof import('@wrongstack/loom');
let loomModule: Promise<LoomModule> | undefined;
const loadLoom = () => {
  loomModule ??= import('@wrongstack/loom');
  return loomModule;
};

export interface CliCommand {
  command: string;
  prefix: string[];
}

export type CliResolution = { cli: CliCommand } | { reason: string };

const RUN_ID = /^lr_[0-9]{14}_[0-9a-f]{6}$/;
const TAIL_MS = 750;
const LIBRARY_TTL_MS = 10_000;
const RUNS_SHOWN = 100;

function ownVersion(): string {
  const stamped = (globalThis as Record<symbol, { version?: string } | undefined>)[
    Symbol.for('wrongstack.standalone-build')
  ]?.version;
  if (stamped) return stamped;
  const req = createRequire(import.meta.url);
  for (const rel of ['../../package.json', '../package.json']) {
    try {
      const pkg = req(rel) as { version?: unknown };
      if (typeof pkg.version === 'string') return pkg.version;
    } catch {
      // next
    }
  }
  return 'dev';
}

/** Where the WrongStack CLI of this install is. Never a bare `wstack` from PATH. */
export function locateCli(
  globalRoot: string,
  env: NodeJS.ProcessEnv = process.env,
  entry: string | undefined = process.argv[1],
): CliCommand | null {
  const override = env['WRONGSTACK_LOOM_WSTACK']?.trim();
  if (override) {
    return /\.(m?js|ts)$/i.test(override)
      ? { command: process.execPath, prefix: [override] }
      : { command: override, prefix: [] };
  }
  if (isStandaloneBinary(entry)) {
    if (standaloneMain(entry) === 'cli') return { command: process.execPath, prefix: [] };
    const installed = installedCliExecutable(globalRoot);
    return installed ? { command: installed, prefix: [] } : null;
  }
  if (entry && /[\\/](cli|wrongstack)[\\/]dist[\\/][^\\/]+\.js$/.test(entry)) {
    return { command: process.execPath, prefix: [entry] };
  }
  return null;
}

let resolved: Promise<CliResolution> | undefined;

/**
 * The CLI, checked with `--version` (never a `loom` probe: an older CLI
 * would take `loom …` as a prompt and start an agent). It must be this
 * build's version, which is the one that knows `wstack loom`.
 */
export function resolveCli(globalRoot: string): Promise<CliResolution> {
  resolved ??= (async (): Promise<CliResolution> => {
    const cli = locateCli(globalRoot);
    if (!cli) {
      return {
        reason:
          'No WrongStack CLI was found for this install; install the CLI (wstack) to run Loom pipelines here.',
      };
    }
    const output = await new Promise<string>((resolve) => {
      execFile(
        cli.command,
        [...cli.prefix, '--version'],
        { timeout: 15_000, windowsHide: true },
        (_err, stdout) => resolve(String(stdout ?? '')),
      );
    });
    const version = /WrongStack (\S+)/.exec(output)?.[1];
    const mine = ownVersion();
    if (!version)
      return { reason: `The WrongStack CLI at ${cli.command} did not report a version` };
    if (mine !== 'dev' && version !== mine && !process.env['WRONGSTACK_LOOM_WSTACK']) {
      return {
        reason: `The WrongStack CLI is ${version}, this app is ${mine}; update the CLI to run Loom pipelines here.`,
      };
    }
    return { cli };
  })();
  return resolved;
}

/** Cut long strings and deep values so a journal line fits a frame. */
export function capValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') {
    return value.length > LOOM_FRAME_MAX_STRING
      ? `${value.slice(0, LOOM_FRAME_MAX_STRING)}… (${value.length - LOOM_FRAME_MAX_STRING} more characters)`
      : value;
  }
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 8) return '…';
  if (Array.isArray(value)) {
    const items = value.slice(0, 200).map((v) => capValue(v, depth + 1));
    if (value.length > 200) items.push(`… ${value.length - 200} more`);
    return items;
  }
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) out[key] = capValue(v, depth + 1);
  return out;
}

function graphOf(pipeline: PipelineDef): LoomGraph {
  return {
    entry: pipeline.entry,
    nodes: Object.entries(pipeline.nodes).map(([id, node]) => ({
      id,
      type: node.type,
      ...(node.title ? { description: node.title } : {}),
    })),
    edges: pipeline.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      ...(edge.when ? { when: edge.when } : {}),
      ...(edge.loop ? { loopMax: edge.loop.max } : {}),
    })),
  };
}

export type LoomBroadcast = (message: { type: string; payload: unknown }) => void;

/** Told about journal lines of runs a conversation started (for its chat push). */
export type LoomRunObserver = (runId: string, event: LoomEvent) => void;

export type LoomVerb = 'start' | 'resume' | 'retry' | 'skip' | 'approve' | 'cancel' | 'pause';

export class LoomHost {
  readonly projectRoot: string;
  private readonly globalRoot: string;
  private readonly stateRoot: string;
  private tailer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private readonly offsets = new Map<string, number>();
  /** Journal end of settled runs, so a reopened run (retry/resume) tails on from there. */
  private readonly settledOffsets = new Map<string, number>();
  /** Set by stop(): a tick already in flight must not broadcast for the old project. */
  private stopped = false;
  private readonly progress: LoomProgressTailer;
  private lastStateKey = '';
  /** The first tick has run (offsets of runs already in progress are set). */
  private primed = false;
  private libraryCache: { at: number; entries: LoomLibraryEntry[] } | null = null;
  private readonly drivers = new Map<string, ChildProcess>();
  broadcast: LoomBroadcast;
  /** Extra listener for journal lines (the chat push); never replaces broadcast. */
  observe: LoomRunObserver | undefined;

  constructor(projectRoot: string, broadcast: LoomBroadcast, observe?: LoomRunObserver) {
    this.projectRoot = projectRoot;
    this.broadcast = broadcast;
    this.observe = observe;
    this.progress = new LoomProgressTailer((message) => this.broadcast(message));
    const paths = resolveWstackPaths({ projectRoot });
    this.globalRoot = paths.globalRoot;
    this.stateRoot = path.join(paths.projectDir, 'loom');
  }

  /** The library, run store and trust store of this project (read-only use). */
  async parts() {
    const L = await loadLoom();
    const userRoot = path.join(this.globalRoot, 'loom');
    const library = new L.LoomLibrary({
      userRoot,
      projectRoot: path.join(this.projectRoot, '.wrongstack', 'loom'),
      revisionsRoot: {
        user: path.join(userRoot, '.revisions'),
        project: path.join(this.stateRoot, 'revisions'),
      },
    });
    return {
      L,
      library,
      runs: new L.RunStore(path.join(this.stateRoot, 'runs')),
      trust: new L.TrustStore(path.join(userRoot, 'trust.json'), this.projectRoot),
    };
  }

  // ---- reading ------------------------------------------------------------

  private async libraryEntries(): Promise<LoomLibraryEntry[]> {
    if (this.libraryCache && Date.now() - this.libraryCache.at < LIBRARY_TTL_MS) {
      return this.libraryCache.entries;
    }
    const { library, trust, L } = await this.parts();
    const entries: LoomLibraryEntry[] = [];
    for (const item of await library.list()) {
      const ref = L.formatRef(item.ref);
      let trusted: boolean | undefined;
      if (item.ref.tier === 'project') {
        trusted = await library
          .read(item.kind, ref)
          .then((read) => trust.isTrusted(read))
          .catch(() => false);
      }
      entries.push({
        kind: item.kind,
        ref,
        tier: item.ref.tier,
        id: item.ref.id,
        ...(item.title ? { title: item.title } : {}),
        ...(item.description ? { description: item.description } : {}),
        ...(item.tags.length ? { tags: item.tags } : {}),
        ...(trusted !== undefined ? { trusted } : {}),
      });
    }
    this.libraryCache = { at: Date.now(), entries };
    return entries;
  }

  private async summary(meta: RunMeta): Promise<LoomRunSummary> {
    const { L, runs } = await this.parts();
    const owner = await L.readLeaseOwner(runs.lockFile(meta.runId)).catch(() => null);
    return {
      runId: meta.runId,
      pipelineId: meta.pipelineId,
      status: meta.status,
      live: owner !== null && L.isProcessAlive(owner.pid),
      trigger: {
        kind: meta.trigger.kind,
        ...(meta.trigger.detail ? { detail: meta.trigger.detail } : {}),
      },
      createdAt: meta.createdAt,
      updatedAt: meta.updatedAt,
      ...(meta.totals?.costUsd !== undefined ? { costUsd: meta.totals.costUsd } : {}),
      ...(meta.error ? { error: meta.error } : {}),
      ...(meta.parent ? { parentRunId: meta.parent.runId } : {}),
    };
  }

  /** Read-only: no lock, no tail repair (a driver may be appending). */
  private async journal(meta: RunMeta) {
    const { library, runs, L } = await this.parts();
    const { pipeline } = library.parsePipelineText(meta.pipelineText, meta.pipelineId);
    const events = await runs.events(meta.runId);
    return { pipeline, events, state: L.replay(pipeline, {}, events) };
  }

  async state(): Promise<LoomState> {
    const cli = await resolveCli(this.globalRoot);
    const { runs, L } = await this.parts();
    const metas = (await runs.list()).slice(0, RUNS_SHOWN);
    const approvals: LoomApprovalView[] = [];
    for (const meta of metas) {
      if (meta.status !== 'waiting') continue;
      const pending = await L.pendingChatApproval(runs, meta).catch(() => null);
      if (pending) {
        const { node, message, options, expiresAt } = pending.request;
        approvals.push({
          runId: meta.runId,
          pipelineId: meta.pipelineId,
          seq: pending.seq,
          node,
          message,
          options,
          expiresAt,
        });
      }
    }
    return {
      available: 'cli' in cli,
      ...('reason' in cli ? { unavailableReason: cli.reason } : {}),
      library: await this.libraryEntries(),
      runs: await Promise.all(metas.map((m) => this.summary(m))),
      approvals,
    };
  }

  async pipeline(ref: string): Promise<LoomPipelineView> {
    const { library, L } = await this.parts();
    const loaded = await library.loadPipeline(ref);
    return {
      ref: L.formatRef(loaded.item.ref),
      graph: graphOf(loaded.pipeline),
      inputs: Object.entries(loaded.pipeline.inputs).map(([name, def]) => ({
        name,
        type: def.type,
        required: def.required === true,
        ...(def.default !== undefined ? { default: def.default } : {}),
        ...(def.description ? { description: def.description } : {}),
      })),
      issues: loaded.issues.map((i) => `${i.severity} ${i.path}: ${i.message}`),
    };
  }

  async snapshot(runId: string): Promise<LoomRunSnapshot> {
    if (!RUN_ID.test(runId)) throw new Error(`Invalid run id '${runId}'`);
    const { runs } = await this.parts();
    const meta = await runs.readMeta(runId);
    const { pipeline, events, state } = await this.journal(meta);
    const dir = runs.runDir(runId);
    const open = state.open;
    const openOrder = open
      ? (events.findLast(
          (event) =>
            event.type === 'node.spawned' &&
            event.node === open.node &&
            event.attempt === open.attempt,
        )?.seq ?? 0)
      : 0;
    // A host that started after `node.spawned` has no cursor for this run;
    // opening it seeds one at byte zero, so no already-visible line is skipped.
    const progress = await this.progress.snapshot(runId, dir, open, openOrder);
    const kept = events.slice(-LOOM_SNAPSHOT_MAX_EVENTS);
    return {
      run: await this.summary(meta),
      graph: graphOf(pipeline),
      events: kept.map((e) => capValue(e) as LoomEventView),
      truncated: kept.length < events.length,
      ...(progress.length ? { progress } : {}),
    };
  }

  // ---- live tail ----------------------------------------------------------

  /** Follow live runs: journal lines as `loom.run.event`, status changes as `loom.state`. */
  watch(): void {
    if (this.tailer || this.stopped) return;
    this.tailer = setInterval(() => void this.tick(), TAIL_MS);
    this.tailer.unref?.();
  }

  stop(): void {
    this.stopped = true;
    if (this.tailer) clearInterval(this.tailer);
    this.tailer = null;
    this.progress.stop();
  }

  private async tick(): Promise<void> {
    if (this.ticking || this.stopped) return;
    this.ticking = true;
    try {
      const { runs } = await this.parts();
      const metas = (await runs.list()).slice(0, RUNS_SHOWN);
      const summaries = await Promise.all(metas.map((m) => this.summary(m)));
      for (const s of summaries) {
        const settled = !s.live && s.status !== 'running' && s.status !== 'waiting';
        if (!settled || this.offsets.has(s.runId)) {
          await this.tail(s.runId, runs.runDir(s.runId));
        } else if (this.progress.has(s.runId)) {
          // The journal is fully read; only a bounded node-output backlog is left.
          await this.progress.tail(s.runId);
        }
        // Deleting the journal offset while lines are still pending would replay
        // the whole journal on the next tick.
        const offset = this.offsets.get(s.runId);
        if (settled && offset !== undefined && !this.progress.has(s.runId)) {
          this.settledOffsets.set(s.runId, offset);
          this.offsets.delete(s.runId);
        }
      }
      const shown = new Set(summaries.map((s) => s.runId));
      for (const runId of this.settledOffsets.keys())
        if (!shown.has(runId)) this.settledOffsets.delete(runId);
      const key = summaries.map((s) => `${s.runId}:${s.status}:${s.live}:${s.updatedAt}`).join('|');
      if (key !== this.lastStateKey) {
        // The key is committed only once the state went out, so a failed read retries.
        if (this.primed) {
          const payload = await this.state();
          if (this.stopped) return;
          this.broadcast({ type: 'loom.state', payload });
        }
        this.lastStateKey = key;
      }
      this.primed = true;
    } catch {
      // A torn run.json or a vanished run dir: the next tick sees a settled tree.
    } finally {
      this.ticking = false;
    }
  }

  private async tail(runId: string, dir: string): Promise<void> {
    const file = path.join(dir, 'events.jsonl');
    const stat = await fsp.stat(file).catch(() => null);
    if (!stat) return;
    const from = this.offsets.get(runId);
    if (from === undefined) {
      // On the first pass, runs already in progress start at their end (clients
      // load a snapshot). A run first seen later is new: tail it from line one;
      // a settled run reopened by retry/resume goes on from where it ended.
      const resumed = this.settledOffsets.get(runId);
      this.settledOffsets.delete(runId);
      // Journals only grow through the loom verbs, so a remembered end past the
      // file's size means it was rewritten from outside: read it from the top
      // (a bare clamp to the size would skip whatever the rewrite holds).
      const resumeAt = resumed !== undefined && resumed <= stat.size ? resumed : 0;
      this.offsets.set(runId, this.primed ? resumeAt : stat.size);
      if (!this.primed) return;
    }
    let start = this.offsets.get(runId) ?? 0;
    if (stat.size < start) {
      // Truncated or replaced by a shorter file: the cursor points past its end
      // and `size > start` would stay false until it regrew beyond the old end.
      start = 0;
      this.offsets.set(runId, 0);
    }
    if (stat.size > start) {
      const handle = await fsp.open(file, 'r');
      try {
        const length = stat.size - start;
        const buffer = Buffer.alloc(length);
        await handle.read(buffer, 0, length, start);
        const text = buffer.toString('utf8');
        const end = text.lastIndexOf('\n');
        if (end >= 0) {
          this.offsets.set(runId, start + Buffer.byteLength(text.slice(0, end + 1), 'utf8'));
          for (const line of text.slice(0, end).split('\n')) {
            if (!line.trim()) continue;
            try {
              const event = JSON.parse(line) as LoomEvent;
              await this.progress.observe(runId, dir, event);
              if (this.stopped) return;
              // A listener that throws must not stop the journal from being read.
              try {
                this.observe?.(runId, event);
              } catch {
                // The observer is an accelerator; the poll in the chat panel remains.
              }
              this.broadcast({
                type: 'loom.run.event',
                payload: { runId, event: capValue(event) },
              });
            } catch {
              // Only complete lines are read; a bad one is skipped, never fatal.
            }
          }
        }
      } finally {
        await handle.close();
      }
    }
    await this.progress.tail(runId);
  }

  // ---- acting (through the CLI) -------------------------------------------

  /**
   * Run `wstack loom <args>` in this project. Long verbs (start, resume,
   * retry, approve) drive the run until it ends; their output goes to a log
   * next to the run state, and an exit with the run still open is reported.
   */
  async launch(
    verb: LoomVerb,
    runId: string,
    args: string[],
    serializedInputs?: string,
    agentRequest?: { signal: AbortSignal; onExit: (code: number | null) => void },
  ): Promise<{ ok: boolean; message: string }> {
    const cli = await resolveCli(this.globalRoot);
    if (!('cli' in cli)) return { ok: false, message: cli.reason };
    const logs = this.driversDir();
    await fsp.mkdir(logs, { recursive: true });
    const logFile = path.join(logs, `${runId}.${verb}.log`);
    // The host owns the hand-off file, never the caller or a different run.
    let inputFile: string | undefined;
    const cleanupInputs = async () => {
      if (inputFile) await fsp.unlink(inputFile).catch(() => undefined);
    };
    const fd = openSync(logFile, 'w');
    let child: ChildProcess;
    try {
      if (verb === 'start' && serializedInputs !== undefined) {
        const dir = path.join(logs, 'inputs');
        await fsp.mkdir(dir, { recursive: true });
        const file = path.join(dir, runId + '.json');
        const handle = await fsp.open(file, 'wx', 0o600);
        inputFile = file;
        try {
          await handle.writeFile(serializedInputs);
        } finally {
          await handle.close();
        }
        args = [...args, '--inputs-file', file];
      }
      agentRequest?.signal.throwIfAborted();
      child = spawn(cli.cli.command, [...cli.cli.prefix, 'loom', ...args], {
        cwd: this.projectRoot,
        env: process.env,
        stdio: ['ignore', fd, fd],
        windowsHide: true,
      });
    } catch (err) {
      await cleanupInputs();
      return {
        ok: false,
        message: `Could not start wstack: ${err instanceof Error ? err.message : String(err)}`,
      };
    } finally {
      closeSync(fd);
    }
    const exited = new Promise<number | null>((resolve) => {
      child.once('error', () => resolve(null));
      child.once('close', (code) => resolve(code));
    }).finally(cleanupInputs);
    if (agentRequest) {
      // Tools read the durable journal; the UI's existing project watcher owns push.
      void exited.then(agentRequest.onExit).catch(() => undefined);
      if (verb !== 'cancel' && verb !== 'pause') {
        return { ok: true, message: 'Driver launched. Check the run status for the outcome.' };
      }
    }
    if (verb === 'cancel' || verb === 'pause') {
      const code = await exited;
      const log = (await fsp.readFile(logFile, 'utf8').catch(() => '')).trim();
      return {
        ok: code === 0,
        message: log.split('\n').pop() || `wstack loom ${verb} exited ${code}`,
      };
    }
    this.drivers.set(runId, child);
    this.watch();
    void exited.then(async (code) => {
      if (this.drivers.get(runId) === child) this.drivers.delete(runId);
      const { runs } = await this.parts();
      const meta = await runs.readMeta(runId).catch(() => null);
      const open = !meta || meta.status === 'running';
      // 1 = the run failed and 3 = it waits (both shown by its state); 2 = refused, null = crashed.
      const refused = code === null || code === 2;
      const neverCreated = !meta && code !== 0;
      if (
        refused ||
        neverCreated ||
        (open && code !== 0 && code !== 1 && code !== 3 && code !== 130)
      ) {
        const log = (await fsp.readFile(logFile, 'utf8').catch(() => '')).trim();
        this.broadcast({
          type: 'loom.error',
          payload: {
            request: `loom.run.${verb}`,
            runId,
            message: `wstack loom ${verb} exited ${code ?? 'abnormally'}: ${log.split('\n').slice(-5).join('\n')}`,
          },
        });
      }
    });
    return { ok: true, message: `wstack loom ${verb} started` };
  }

  /**
   * Run a short `wstack loom <args>` and wait for it (library writes, trust,
   * arm). The library listing is reloaded and pushed afterwards.
   */
  async exec(
    args: string[],
    timeoutMs = 120_000,
  ): Promise<{ code: number | null; output: string }> {
    const result = await this.execRaw(['loom', ...args], timeoutMs);
    this.libraryCache = null;
    this.broadcast({ type: 'loom.state', payload: await this.state() });
    return result;
  }

  /** Run `wstack <args>` (no `loom` prefix) and wait for it; nothing is pushed. */
  async execRaw(
    args: string[],
    timeoutMs = 60_000,
  ): Promise<{ code: number | null; output: string }> {
    const cli = await resolveCli(this.globalRoot);
    if (!('cli' in cli)) return { code: null, output: cli.reason };
    return new Promise<{ code: number | null; output: string }>((resolve) => {
      execFile(
        cli.cli.command,
        [...cli.cli.prefix, ...args],
        {
          cwd: this.projectRoot,
          env: process.env,
          timeout: timeoutMs,
          maxBuffer: 8 * 1024 * 1024,
          windowsHide: true,
        },
        (err, stdout, stderr) => {
          const code =
            err && typeof (err as { code?: unknown }).code === 'number'
              ? ((err as { code: number }).code as number)
              : err
                ? null
                : 0;
          resolve({ code, output: `${String(stdout ?? '')}${String(stderr ?? '')}`.trim() });
        },
      );
    });
  }

  /** The user's WrongStack home (`~/.wrongstack`). */
  globalRootDir(): string {
    return this.globalRoot;
  }

  /**
   * Start `wstack loom <args>` to outlive this request (serve): detached, its
   * output in a log beside the run state.
   */
  async spawnDetached(name: string, args: string[]): Promise<{ ok: boolean; message: string }> {
    const cli = await resolveCli(this.globalRoot);
    if (!('cli' in cli)) return { ok: false, message: cli.reason };
    await fsp.mkdir(this.driversDir(), { recursive: true });
    const fd = openSync(path.join(this.driversDir(), `${name}.log`), 'w');
    try {
      const child = spawn(cli.cli.command, [...cli.cli.prefix, 'loom', ...args], {
        cwd: this.projectRoot,
        env: process.env,
        stdio: ['ignore', fd, fd],
        detached: true,
        windowsHide: true,
      });
      child.once('error', () => undefined);
      child.unref();
      return { ok: true, message: `wstack loom ${args[0]} started (pid ${child.pid ?? '?'})` };
    } catch (err) {
      return { ok: false, message: `Could not start wstack: ${(err as Error).message}` };
    } finally {
      closeSync(fd);
    }
  }

  /** The project's Loom state directory (runs, drivers, scheduler lease). */
  stateDir(): string {
    return this.stateRoot;
  }

  /** Where driver logs and start inputs live, beside the run state. */
  driversDir(): string {
    return path.join(this.stateRoot, 'drivers');
  }

  /** Drivers this server started that are still running. */
  activeDrivers(): string[] {
    return [...this.drivers.keys()];
  }
}

let current: LoomHost | null = null;

/** The project's one host, when a Loom request has already created it. */
export function currentLoomHost(): LoomHost | null {
  return current;
}

/** One host, for the project this server shows; switching projects stops the old tail. */
export function loomHostFor(
  projectRoot: string,
  broadcast: LoomBroadcast,
  observe?: LoomRunObserver,
): LoomHost {
  if (current && current.projectRoot === projectRoot) {
    current.broadcast = broadcast;
    current.observe = observe;
    return current;
  }
  current?.stop();
  current = new LoomHost(projectRoot, broadcast, observe);
  return current;
}

export const isLoomRunId = (value: unknown): value is string =>
  typeof value === 'string' && RUN_ID.test(value);
