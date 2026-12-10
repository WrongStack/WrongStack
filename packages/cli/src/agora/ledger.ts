/**
 * Durable per-run Agora ledger.
 *
 * One JSON file per run under `stateDir`, recording what a run has confirmed:
 * the plan cursor, the card it works on, confirmed file paths, path leases
 * (path → owner), commits created locally, and which of those are provably
 * pushed. Every mutation goes through `update()` and is persisted with an
 * fsync + atomic rename, so a crash never leaves a half-written ledger.
 *
 * The API is deliberately small:
 * - `read()`     — last persisted state (empty default when the run is new).
 * - `update(fn)` — read-apply-persist; `fn` mutates the draft or returns a
 *                  full replacement state. Updates from one process are
 *                  serialized; a single run is expected to be the sole writer
 *                  of its own ledger (cross-process locking is out of scope).
 * - `resume()`   — conservative rebuild after a crash. It re-reads the ledger
 *                  and cross-checks it against live git evidence:
 *     - files whose ledger entry no longer exists on disk are dropped, unless
 *       git proves a tracked deletion in this working tree (a deletion the
 *       run performed is confirmed work and stays recorded); without usable
 *       git the exception never applies (fail closed);
 *     - commits that no longer verify as objects are dropped;
 *     - `pushedCommits` entries are downgraded to local-only unless a
 *       remote-tracking branch still contains them (no network, no fetch);
 *     - unrecorded commits are NEVER adopted from git log — commit markers,
 *       authorship, and dates are not authority; the run records its own
 *       commits explicitly via `update()`;
 *     - dirty/untracked working-tree paths found via `git diff` /
 *       `git ls-files --others` are reported as `pendingFiles` and are NEVER
 *       adopted into `state.files` — confirmation is always explicit.
 * - `rebuildOwnership()` — nonmutating classification of the working tree
 *                  into `ownPaths` (ledger-confirmed paths still on disk) and
 *                  `unconfirmedPaths` (dirty/untracked paths without ledger
 *                  confirmation; never adopted). Writes nothing.
 */
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { runGit } from '../services/run-git.js';

/** Persisted per-run state. `pushedCommits ⊆ localCommits` is an invariant. */
export interface AgoraLedgerState {
  /** Position in the plan/card stream this run is progressing through. */
  cursor?: string;
  /** Card the run is currently working. */
  cardId?: string;
  /** Repo-relative paths the run has confirmed as its work. */
  files: string[];
  /** Path → owner id; coordination hints, not enforced here. */
  leases: Record<string, string>;
  /** Commits created locally by this run (full or short shas). */
  localCommits: string[];
  /** Subset of `localCommits` still provably contained by a remote-tracking branch. */
  pushedCommits: string[];
  cardPushedCommits?: string[];
}

/** Callback for `update()`: mutate the draft, or return a full replacement. */
export type AgoraLedgerUpdateFn = (
  draft: AgoraLedgerState,
) => AgoraLedgerState | void | Promise<AgoraLedgerState | void>;

/** Result of the conservative rebuild in `resume()`. */
export interface AgoraResumeReport {
  /** Rebuilt state; persisted back to disk when it differs from the ledger. */
  state: AgoraLedgerState;
  /** Working-tree changes found by git; never adopted into `state.files`. */
  pendingFiles: string[];
  /** Ledger files that vanished without a git-proven tracked deletion (or were malformed) — removed. */
  droppedFiles: string[];
  /** Ledger commits that no longer verify in the repo — removed. */
  droppedCommits: string[];
  /** Commits demoted from `pushedCommits` to local-only (no longer provable). */
  downgradedCommits: string[];
  /** False when `cwd` is not a usable git repo (no git cross-checks ran). */
  gitAvailable: boolean;
}

/** Nonmutating working-tree ownership classification from `rebuildOwnership()`. */
export interface AgoraOwnership {
  /** Ledger-confirmed paths git can account for: still on disk, or a git-proven tracked deletion (sorted). */
  ownPaths: string[];
  /** Dirty/untracked paths without ledger confirmation; never adopted (sorted). */
  unconfirmedPaths: string[];
}

/** On-disk envelope: bookkeeping metadata plus the state proper. */
interface AgoraLedgerFile {
  version: 1;
  runId: string;
  createdAt: string;
  updatedAt: string;
  /** HEAD at the run's first write; audit anchor for diagnostics only. */
  baseHead: string | null;
  state: AgoraLedgerState;
}

const LEDGER_VERSION = 1;
const RUN_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
/** Commit-shaped strings only; anything else is treated as a missing commit. */
const SHA_PATTERN = /^[0-9a-fA-F]{4,64}$/;

export function emptyAgoraState(): AgoraLedgerState {
  return { files: [], leases: {}, localCommits: [], pushedCommits: [] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === 'string'))];
}

function stringRecord(value: unknown): Record<string, string> {
  if (!isRecord(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

/**
 * Trust-boundary normalization for ledger state read from disk or produced by
 * an update callback: unknown fields are dropped, non-strings filtered, arrays
 * deduped, and the `pushed ⊆ local` invariant repaired.
 */
export function normalizeAgoraState(raw: unknown): AgoraLedgerState {
  const source = isRecord(raw) ? raw : {};
  const next: AgoraLedgerState = {
    files: uniqueStrings(source['files']),
    leases: stringRecord(source['leases']),
    localCommits: uniqueStrings(source['localCommits']),
    pushedCommits: uniqueStrings(source['pushedCommits']),
  };
  if (Array.isArray(source['cardPushedCommits'])) {
    next.cardPushedCommits = uniqueStrings(source['cardPushedCommits']).filter((sha) =>
      next.pushedCommits.includes(sha),
    );
  }
  const cursor = source['cursor'];
  if (typeof cursor === 'string') next.cursor = cursor;
  const cardId = source['cardId'];
  if (typeof cardId === 'string') next.cardId = cardId;
  const local = new Set(next.localCommits);
  for (const sha of next.pushedCommits) {
    if (!local.has(sha)) next.localCommits.push(sha);
  }
  return next;
}

/** Git prints repo-relative paths; the ledger always stores forward slashes. */
function normalizeRepoPath(value: string): string {
  return value.replaceAll('\\', '/').replace(/^\.\//, '');
}

/** Only plain repo-relative paths are ever verified or adopted. */
function isPlainRelativePath(value: string): boolean {
  if (value === '' || value.startsWith('/') || /^[A-Za-z]:/.test(value)) return false;
  const segments = value.split('/');
  return !segments.includes('..') && !segments.includes('');
}

function splitNulSeparated(stdout: string): string[] {
  return stdout
    .split('\0')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

export class AgoraLedger {
  private chainTail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly stateDir: string,
    readonly runId: string,
    private readonly cwd: string,
  ) {
    if (!stateDir) throw new Error('AgoraLedger requires a non-empty stateDir');
    if (!cwd) throw new Error('AgoraLedger requires a non-empty cwd');
    if (!RUN_ID_PATTERN.test(runId)) {
      throw new Error(
        `AgoraLedger runId must match /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/ (no path separators): ${JSON.stringify(runId)}`,
      );
    }
  }

  /** Path of the JSON file backing this run's ledger. */
  get ledgerPath(): string {
    return path.join(this.stateDir, `agora-${this.runId}.ledger.json`);
  }

  /** Last persisted state; empty default when the run has not written yet. */
  async read(): Promise<AgoraLedgerState> {
    return (await this.loadFile()).state;
  }

  /**
   * Apply `fn` to the current state and persist the result atomically.
   * Mutate the draft in place, or return a full replacement state.
   */
  async update(fn: AgoraLedgerUpdateFn): Promise<AgoraLedgerState> {
    return this.enqueue(() => this.applyUpdate(fn));
  }

  /**
   * Conservative rebuild from the ledger plus live git evidence; persists the
   * rebuilt state when it differs from what was stored.
   */
  async resume(): Promise<AgoraResumeReport> {
    return this.enqueue(() => this.applyResume());
  }

  /**
   * Nonmutating working-tree classification: `ownPaths` are ledger-confirmed
   * paths git can account for — still on disk, or a git-proven tracked
   * deletion (the run's deletion is owned work). `unconfirmedPaths` are
   * dirty/untracked paths without ledger confirmation and are never adopted.
   * A confirmed path missing without git proof appears in neither bucket
   * (resume() reports those as `droppedFiles`). Writes nothing.
   */
  async rebuildOwnership(): Promise<AgoraOwnership> {
    const state = normalizeAgoraState((await this.loadFile()).state);
    const gitUsable = await this.gitUsable();
    const deletedTracked = gitUsable ? await this.deletedTrackedPaths() : new Set<string>();
    const own = new Set<string>();
    for (const entry of state.files) {
      const normalized = normalizeRepoPath(entry);
      if (!isPlainRelativePath(normalized)) continue;
      try {
        await fs.stat(path.join(this.cwd, ...normalized.split('/')));
        own.add(normalized);
      } catch {
        // Git-proven tracked deletion of an own file counts as owned work;
        // unprovable absence does not — fail closed.
        if (deletedTracked.has(normalized)) own.add(normalized);
      }
    }
    const unconfirmed = gitUsable ? (await this.dirtyPaths()).filter((p) => !own.has(p)) : [];
    return { ownPaths: [...own].sort(), unconfirmedPaths: unconfirmed };
  }

  /** Serialize mutating operations so one process never interleaves RMW cycles. */
  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const result = this.chainTail.then(job, job);
    this.chainTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private async loadFile(): Promise<AgoraLedgerFile> {
    let raw: string;
    try {
      raw = await fs.readFile(this.ledgerPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
        const now = new Date().toISOString();
        return {
          version: LEDGER_VERSION,
          runId: this.runId,
          createdAt: now,
          updatedAt: now,
          baseHead: null,
          state: emptyAgoraState(),
        };
      }
      throw err;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(
        `Agora ledger ${this.ledgerPath} is corrupt (unparseable JSON): ${(err as Error).message}`,
      );
    }
    if (
      !isRecord(parsed) ||
      parsed['version'] !== LEDGER_VERSION ||
      parsed['runId'] !== this.runId
    ) {
      throw new Error(`Agora ledger ${this.ledgerPath} is corrupt (unexpected envelope or runId)`);
    }
    const baseHead = parsed['baseHead'];
    return {
      version: LEDGER_VERSION,
      runId: this.runId,
      createdAt:
        typeof parsed['createdAt'] === 'string' ? parsed['createdAt'] : new Date().toISOString(),
      updatedAt:
        typeof parsed['updatedAt'] === 'string' ? parsed['updatedAt'] : new Date().toISOString(),
      baseHead: typeof baseHead === 'string' && SHA_PATTERN.test(baseHead) ? baseHead : null,
      state: normalizeAgoraState(parsed['state']),
    };
  }

  /** fsync + atomic rename; a crash never leaves a partial ledger behind. */
  private async persist(file: AgoraLedgerFile): Promise<void> {
    await fs.mkdir(this.stateDir, { recursive: true });
    const tmp = `${this.ledgerPath}.tmp-${process.pid}-${randomBytes(6).toString('hex')}`;
    const handle = await fs.open(tmp, 'w');
    try {
      await handle.writeFile(JSON.stringify(file, null, 2), 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await fs.rename(tmp, this.ledgerPath);
    } catch (err) {
      // Cleanup of our own failed temp artifact; the rename error itself is rethrown.
      await fs.rm(tmp, { force: true }).catch(() => undefined);
      throw err;
    }
  }

  private async applyUpdate(fn: AgoraLedgerUpdateFn): Promise<AgoraLedgerState> {
    const file = await this.loadFile();
    const draft = normalizeAgoraState(file.state);
    const returned = await fn(draft);
    const next = normalizeAgoraState(returned ?? draft);
    if (file.baseHead === null) file.baseHead = await this.currentHead();
    file.updatedAt = new Date().toISOString();
    file.state = next;
    await this.persist(file);
    return next;
  }

  private async applyResume(): Promise<AgoraResumeReport> {
    const file = await this.loadFile();
    const before = JSON.stringify(file.state);
    const state = normalizeAgoraState(file.state);
    const report: AgoraResumeReport = {
      state,
      pendingFiles: [],
      droppedFiles: [],
      droppedCommits: [],
      downgradedCommits: [],
      gitAvailable: false,
    };

    const gitAvailable = await this.gitUsable();
    report.gitAvailable = gitAvailable;

    // Files: only plain relative paths stay confirmed. A path must still
    // exist on disk, OR git must prove it is a tracked deletion in this
    // working tree (a deletion the run performed is confirmed work). Without
    // usable git the exception never applies — fail closed.
    const deletedTracked = gitAvailable ? await this.deletedTrackedPaths() : new Set<string>();
    const keptFiles: string[] = [];
    for (const entry of state.files) {
      const normalized = normalizeRepoPath(entry);
      if (!isPlainRelativePath(normalized)) {
        report.droppedFiles.push(entry);
        continue;
      }
      try {
        await fs.stat(path.join(this.cwd, ...normalized.split('/')));
        keptFiles.push(normalized);
      } catch {
        if (deletedTracked.has(normalized)) keptFiles.push(normalized);
        else report.droppedFiles.push(entry);
      }
    }
    state.files = keptFiles;

    // Commits: verify each recorded commit still exists as an object.
    if (gitAvailable) {
      const keptCommits: string[] = [];
      for (const sha of state.localCommits) {
        if (SHA_PATTERN.test(sha) && (await this.commitExists(sha))) keptCommits.push(sha);
        else report.droppedCommits.push(sha);
      }
      state.localCommits = keptCommits;
    }

    // Pushed-ness must be re-provable against remote-tracking refs (no fetch).
    const pushStatus = new Map<string, boolean>();
    const pushedBefore = [...state.pushedCommits];
    if (gitAvailable) {
      const localSet = new Set(state.localCommits);
      for (const sha of state.pushedCommits) {
        if (!localSet.has(sha)) continue;
        pushStatus.set(sha, await this.isPushed(sha));
      }
      state.pushedCommits = state.pushedCommits.filter((sha) => pushStatus.get(sha) === true);
      for (const sha of pushedBefore) {
        if (pushStatus.get(sha) === false) report.downgradedCommits.push(sha);
      }
    }

    // Unrecorded commits are never adopted from git log: commit markers,
    // authorship, and dates are not authority. The run records its own
    // commits explicitly via update().
    // Working-tree evidence: dirty and untracked paths are reported, never adopted.
    if (gitAvailable) {
      report.pendingFiles = await this.dirtyPaths();
    }

    if (JSON.stringify(state) !== before) {
      file.state = state;
      file.updatedAt = new Date().toISOString();
      await this.persist(file);
    }
    return report;
  }

  private async currentHead(): Promise<string | null> {
    const result = await runGit(['rev-parse', '--verify', 'HEAD'], this.cwd);
    const head = result.stdout.trim();
    return result.code === 0 && head !== '' ? head : null;
  }

  private async gitUsable(): Promise<boolean> {
    return (await runGit(['rev-parse', '--git-dir'], this.cwd)).code === 0;
  }

  /** Dirty (staged/unstaged tracked changes) plus untracked paths, sorted; NUL-safe. */
  private async dirtyPaths(): Promise<string[]> {
    const pending = new Set<string>();
    let diff = await runGit(['diff', '--name-only', '-z', 'HEAD'], this.cwd);
    if (diff.code !== 0) diff = await runGit(['diff', '--name-only', '-z'], this.cwd);
    if (diff.code === 0) {
      for (const entry of splitNulSeparated(diff.stdout)) pending.add(normalizeRepoPath(entry));
    }
    const others = await runGit(['ls-files', '--others', '--exclude-standard', '-z'], this.cwd);
    if (others.code === 0) {
      for (const entry of splitNulSeparated(others.stdout)) pending.add(normalizeRepoPath(entry));
    }
    return [...pending].sort();
  }

  /**
   * Tracked paths git proves deleted in this working tree: deletions against
   * HEAD (staged via `git rm` or unstaged), or against the index when the
   * branch has no HEAD yet. An empty set on any git failure — fail closed.
   */
  private async deletedTrackedPaths(): Promise<Set<string>> {
    let result = await runGit(['diff', '--name-only', '--diff-filter=D', '-z', 'HEAD'], this.cwd);
    if (result.code !== 0)
      result = await runGit(['diff', '--name-only', '--diff-filter=D', '-z'], this.cwd);
    return result.code === 0
      ? new Set(splitNulSeparated(result.stdout).map(normalizeRepoPath))
      : new Set<string>();
  }

  private async commitExists(sha: string): Promise<boolean> {
    const result = await runGit(['rev-parse', '--verify', '--quiet', `${sha}^{commit}`], this.cwd);
    return result.code === 0;
  }

  /** Local-only evidence: contained by some remote-tracking branch, no fetch. */
  private async isPushed(sha: string): Promise<boolean> {
    const result = await runGit(['branch', '-r', '--contains', sha], this.cwd);
    return result.code === 0 && result.stdout.trim() !== '';
  }
}
