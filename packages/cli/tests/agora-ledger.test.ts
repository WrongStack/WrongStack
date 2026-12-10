/**
 * Dedicated tests for the durable per-run Agora ledger
 * (`src/agora/ledger.ts`): state round-trips with atomic persistence,
 * in-process update serialization, corruption handling, and the conservative
 * `resume()` / nonmutating `rebuildOwnership()` rebuild against real git
 * evidence in disposable fixture repositories.
 *
 * Git usage: the LEDGER itself never stages, commits, or pushes. The fixture
 * helpers below only create throwaway repos under the OS temp dir to produce
 * the git evidence (diff, deletions, remote-tracking refs) that `resume()`
 * consumes — `git update-ref refs/remotes/...` simulates "pushed" locally,
 * no network.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgoraLedger, emptyAgoraState, normalizeAgoraState } from '../src/agora/ledger.js';

let root: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-agora-'));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

// ────────────────────────────────────────────────────────────── fixture helpers

const AUTHOR = ['-c', 'user.name=agora-test', '-c', 'user.email=agora@example.test'];

function git(args: string[], cwd: string, extraEnv?: NodeJS.ProcessEnv): string {
  return execFileSync('git', args, {
    cwd,
    env: { ...process.env, ...(extraEnv ?? {}) },
    encoding: 'utf8',
    windowsHide: true,
  });
}

async function makeRepo(): Promise<{ repo: string; head: string }> {
  const repo = path.join(root, 'repo');
  await fs.mkdir(repo);
  git(['init', '-b', 'main'], repo);
  await fs.writeFile(path.join(repo, 'README.md'), 'init\n');
  git(['add', 'README.md'], repo);
  git([...AUTHOR, 'commit', '-m', 'init'], repo);
  return { repo, head: git(['rev-parse', 'HEAD'], repo).trim() };
}

/** Commit a new file in the fixture repo; returns the new HEAD sha. */
async function commitFile(
  repo: string,
  name: string,
  body: string,
  message = 'work',
): Promise<string> {
  await fs.writeFile(path.join(repo, name), body);
  git(['add', name], repo);
  git([...AUTHOR, 'commit', '-m', message], repo);
  return git(['rev-parse', 'HEAD'], repo).trim();
}

/** Local-only "push" simulation: a remote-tracking ref, no network. */
function markPushed(repo: string, sha: string): void {
  git(['update-ref', 'refs/remotes/origin/main', sha], repo);
}

function stateDir(): string {
  return path.join(root, 'state');
}

function makeLedger(repo: string): AgoraLedger {
  return new AgoraLedger(stateDir(), 'run-1', repo);
}

async function makePlainDir(): Promise<string> {
  const dir = path.join(root, 'plain');
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

// ─────────────────────────────────────────────────────── state store basics

describe('AgoraLedger state store', () => {
  it('reads an empty default for a run that never wrote, and derives its ledger path', async () => {
    const cwd = await makePlainDir();
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    expect(ledger.ledgerPath).toBe(path.join(stateDir(), 'agora-run-1.ledger.json'));
    expect(await ledger.read()).toEqual(emptyAgoraState());
    // Reads never create storage; the first write does.
    await expect(fs.stat(stateDir())).rejects.toMatchObject({ code: 'ENOENT' });
    await ledger.update(() => {});
    expect((await fs.stat(stateDir())).isDirectory()).toBe(true);
  });

  it('persists updates durably and round-trips them through read()', async () => {
    const cwd = await makePlainDir();
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    const state = await ledger.update((s) => {
      s.cursor = 'c1';
      s.cardId = 'card-1';
      s.files.push('a.ts');
      s.leases['a.ts'] = 'ag-1';
      s.localCommits.push('abc123');
      s.pushedCommits.push('abc123');
    });
    expect(state.files).toEqual(['a.ts']);
    expect(state.cursor).toBe('c1');
    expect(state.cardId).toBe('card-1');
    expect(await ledger.read()).toEqual(state);
    const raw = JSON.parse(await fs.readFile(ledger.ledgerPath, 'utf8')) as {
      version: number;
      runId: string;
      baseHead: string | null;
      state: unknown;
    };
    expect(raw.version).toBe(1);
    expect(raw.runId).toBe('run-1');
    expect(raw.baseHead).toBeNull(); // no git repo in cwd → best-effort capture
    expect(raw.state).toEqual(state);
  });

  it('supports async callbacks and full replacement states', async () => {
    const cwd = await makePlainDir();
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    await ledger.update(async (s) => {
      await new Promise((resolve) => setImmediate(resolve));
      s.files.push('a.ts');
    });
    const replaced = await ledger.update(() => ({
      ...emptyAgoraState(),
      cursor: 'step-2',
      files: ['b.ts'],
    }));
    expect(replaced.files).toEqual(['b.ts']);
    expect(replaced.cursor).toBe('step-2');
    expect(await ledger.read()).toEqual(replaced);
  });

  it('serializes concurrent updates so no write is lost', async () => {
    const cwd = await makePlainDir();
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    const tick = () => new Promise((resolve) => setImmediate(resolve));
    await Promise.all([
      ledger.update(async (s) => {
        await tick();
        s.files.push('a.ts');
      }),
      ledger.update(async (s) => {
        await tick();
        s.files.push('b.ts');
      }),
    ]);
    // Without serialization the second update would start from the empty
    // state and the first write would be lost.
    expect((await ledger.read()).files).toEqual(['a.ts', 'b.ts']);
  });

  it('refuses corrupt ledgers instead of silently destroying them', async () => {
    const cwd = await makePlainDir();
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    await fs.mkdir(stateDir(), { recursive: true });
    await fs.writeFile(ledger.ledgerPath, '{ not json');
    await expect(ledger.read()).rejects.toThrow(/corrupt/);
    await expect(ledger.update(() => {})).rejects.toThrow(/corrupt/);
    expect(await fs.readFile(ledger.ledgerPath, 'utf8')).toBe('{ not json');
    // A valid JSON envelope for another run must also be refused.
    await fs.writeFile(
      ledger.ledgerPath,
      JSON.stringify({ version: 1, runId: 'other-run', state: {} }),
    );
    await expect(ledger.read()).rejects.toThrow(/corrupt/);
    expect(await fs.readFile(ledger.ledgerPath, 'utf8')).toContain('other-run');
  });

  it('rejects runIds that could escape the state directory', () => {
    const cwd = 'whatever';
    for (const runId of ['', '../escape', 'a/b', 'a\\b', '.hidden', 'x'.repeat(121)]) {
      expect(() => new AgoraLedger(stateDir(), runId, cwd)).toThrow(/runId/);
    }
    for (const runId of ['run-1', 'RUN.1_2', 'x'.repeat(120)]) {
      expect(() => new AgoraLedger(stateDir(), runId, cwd)).not.toThrow();
    }
  });

  it('normalizes untrusted state at the trust boundary', () => {
    expect(
      normalizeAgoraState({
        files: ['a.ts', 'a.ts', 42],
        leases: { x: 1, y: 'agent-1' },
        pushedCommits: ['c1'],
        cursor: null,
        junk: 'dropped',
      }),
    ).toEqual({
      files: ['a.ts'],
      leases: { y: 'agent-1' },
      localCommits: ['c1'],
      pushedCommits: ['c1'],
    });
    // pushed ⊆ local invariant is repaired.
    expect(normalizeAgoraState({ pushedCommits: ['c1'] }).localCommits).toEqual(['c1']);
    expect(normalizeAgoraState(null)).toEqual(emptyAgoraState());
    expect(normalizeAgoraState('nope')).toEqual(emptyAgoraState());
  });

  it('resumes conservatively without git: files existence-checked, commits preserved (fail closed)', async () => {
    const cwd = await makePlainDir();
    await fs.writeFile(path.join(cwd, 'real.txt'), 'x\n');
    const ledger = new AgoraLedger(stateDir(), 'run-1', cwd);
    await ledger.update((s) => {
      s.files = ['real.txt', 'gone.txt', '../escape.txt'];
      s.localCommits = ['1234567890abcdef'];
      s.pushedCommits = ['1234567890abcdef'];
    });
    const report = await ledger.resume();
    expect(report.gitAvailable).toBe(false);
    expect(report.state.files).toEqual(['real.txt']);
    expect(report.droppedFiles.sort()).toEqual(['../escape.txt', 'gone.txt']);
    // Without git there is no counter-evidence: never destroy recorded commits.
    expect(report.state.localCommits).toEqual(['1234567890abcdef']);
    expect(report.state.pushedCommits).toEqual(['1234567890abcdef']);
    expect(report.pendingFiles).toEqual([]);
    expect(report.downgradedCommits).toEqual([]);
    expect((await ledger.read()).files).toEqual(['real.txt']);
    const ownership = await ledger.rebuildOwnership();
    expect(ownership.ownPaths).toEqual(['real.txt']);
    expect(ownership.unconfirmedPaths).toEqual([]);
  });
});

// ───────────────────────────────────────────────── resume against git evidence

describe('AgoraLedger resume with git fixtures', () => {
  it('leaves a clean repository and fresh ledger untouched', async () => {
    const { repo } = await makeRepo();
    const report = await makeLedger(repo).resume();
    expect(report.gitAvailable).toBe(true);
    expect(report.state).toEqual(emptyAgoraState());
    expect(report.pendingFiles).toEqual([]);
    expect(report.droppedFiles).toEqual([]);
    expect(report.droppedCommits).toEqual([]);
    expect(report.downgradedCommits).toEqual([]);
  });

  it('keeps confirmed files that still exist, drops missing/malformed ones, and persists the rebuild', async () => {
    const { repo } = await makeRepo();
    await fs.writeFile(path.join(repo, 'kept.txt'), 'confirmed\n');
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.files = ['kept.txt', 'gone.txt', '../escape.txt'];
      s.leases = { 'kept.txt': 'agent-9' };
      s.cursor = 'step-2';
      s.cardId = 'card-7';
    });
    const report = await ledger.resume();
    expect(report.state.files).toEqual(['kept.txt']);
    expect(report.droppedFiles.sort()).toEqual(['../escape.txt', 'gone.txt']);
    expect(report.state.leases).toEqual({ 'kept.txt': 'agent-9' });
    expect(report.state.cursor).toBe('step-2');
    expect(report.state.cardId).toBe('card-7');
    expect((await ledger.read()).files).toEqual(['kept.txt']);
    // A confirmed-but-uncommitted path is owned AND shows up as working-tree evidence.
    expect(report.pendingFiles).toContain('kept.txt');
  });

  it('never adopts unconfirmed dirty or untracked paths into state.files', async () => {
    const { repo } = await makeRepo();
    await commitFile(repo, 'tracked.txt', 'v1\n');
    await fs.appendFile(path.join(repo, 'tracked.txt'), 'v2\n');
    await fs.writeFile(path.join(repo, 'untracked.txt'), 'new\n');
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.files = ['tracked.txt'];
    });
    const report = await ledger.resume();
    expect(report.pendingFiles).toEqual(['tracked.txt', 'untracked.txt']);
    expect(report.state.files).toEqual(['tracked.txt']);
    expect((await ledger.read()).files).toEqual(['tracked.txt']);
  });

  it('never adopts unrecorded commits from git log, even ones carrying run markers', async () => {
    const { repo } = await makeRepo();
    const ledger = makeLedger(repo);
    await ledger.update(() => {}); // records baseHead = head
    // A run-id marker in the message is not authority: ownership is recorded
    // explicitly via update(), never inferred from git log.
    await commitFile(repo, 'a.md', 'a\n', 'work\n\nAgora-Run: run-1');
    await commitFile(repo, 'b.md', 'b\n');
    const report = await ledger.resume();
    expect(report.state.localCommits).toEqual([]);
    expect(report.state.pushedCommits).toEqual([]);
  });

  it('drops ledger commits that no longer verify and keeps real ones', async () => {
    const { repo, head } = await makeRepo();
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.localCommits = [head, 'deadbeef00112233'];
    });
    const report = await ledger.resume();
    expect(report.state.localCommits).toEqual([head]);
    expect(report.droppedCommits).toEqual(['deadbeef00112233']);
  });

  it('downgrades pushedCommits that remote-tracking refs no longer contain, and keeps provable ones', async () => {
    const { repo, head } = await makeRepo();
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.localCommits = [head];
      s.pushedCommits = [head];
    });
    const report = await ledger.resume();
    expect(report.downgradedCommits).toEqual([head]);
    expect(report.state.pushedCommits).toEqual([]);
    expect(report.state.localCommits).toEqual([head]);
    // Once a remote-tracking branch contains the commit again, the claim survives.
    markPushed(repo, head);
    await ledger.update((s) => {
      s.pushedCommits = [head];
    });
    const second = await ledger.resume();
    expect(second.downgradedCommits).toEqual([]);
    expect(second.state.pushedCommits).toEqual([head]);
  });

  it('keeps git-proven tracked deletions of own files and drops unprovable missing ones', async () => {
    const { repo } = await makeRepo();
    await commitFile(repo, 'deleted.txt', 'd\n');
    await commitFile(repo, 'staged-del.txt', 's\n');
    await fs.writeFile(path.join(repo, 'kept.txt'), 'confirmed\n');
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.files = ['kept.txt', 'deleted.txt', 'staged-del.txt', 'gone.txt'];
    });
    await fs.rm(path.join(repo, 'deleted.txt'), { force: true }); // unstaged deletion
    git(['rm', 'staged-del.txt'], repo); // staged deletion
    const report = await ledger.resume();
    // A deletion the run performed is confirmed work; it stays recorded.
    expect(report.state.files).toEqual(['kept.txt', 'deleted.txt', 'staged-del.txt']);
    expect(report.droppedFiles).toEqual(['gone.txt']);
    // The deletions remain visible working-tree evidence.
    expect(report.pendingFiles).toContain('deleted.txt');
    expect(report.pendingFiles).toContain('staged-del.txt');
    const ownership = await ledger.rebuildOwnership();
    expect(ownership.ownPaths).toEqual(['deleted.txt', 'kept.txt', 'staged-del.txt']);
    expect(ownership.unconfirmedPaths).toEqual([]);
  });

  it('fails closed when git cannot prove tracking (corrupt index)', async () => {
    const { repo, head } = await makeRepo();
    await commitFile(repo, 'owned.txt', 'x\n');
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.files = ['owned.txt'];
    });
    await fs.rm(path.join(repo, 'owned.txt'), { force: true }); // deleted from worktree
    await fs.writeFile(path.join(repo, '.git', 'index'), 'this is not an index');
    const report = await ledger.resume();
    // git is present but cannot prove the tracking: the missing own file is dropped.
    expect(report.gitAvailable).toBe(true);
    expect(report.state.files).toEqual([]);
    expect(report.droppedFiles).toEqual(['owned.txt']);
    expect(head).toBeTruthy();
  });

  it('classifies ownership nonmutatingly into ownPaths and unconfirmedPaths', async () => {
    const { repo } = await makeRepo();
    await commitFile(repo, 'tracked.txt', 'v1\n');
    const ledger = makeLedger(repo);
    await ledger.update((s) => {
      s.files = ['tracked.txt', 'missing.txt'];
    });
    await fs.appendFile(path.join(repo, 'tracked.txt'), 'v2\n');
    await fs.writeFile(path.join(repo, 'stray.txt'), 'x\n');
    const before = await fs.readFile(ledger.ledgerPath, 'utf8');
    const ownership = await ledger.rebuildOwnership();
    expect(ownership.ownPaths).toEqual(['tracked.txt']);
    expect(ownership.unconfirmedPaths).toEqual(['stray.txt']);
    // Nonmutating: ledger bytes and stored state untouched.
    expect(await fs.readFile(ledger.ledgerPath, 'utf8')).toBe(before);
    expect((await ledger.read()).files).toEqual(['tracked.txt', 'missing.txt']);
  });
});
