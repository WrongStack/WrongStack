import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { runGit } from '../services/run-git.js';

// Export the tracked tree, never the dirty shared folder or its Git metadata.
export async function exportTree(cwd: string, signal: AbortSignal) {
  const parent = path.join(homedir(), '.cache', 'wrongstack', 'agora', 'exports');
  await mkdir(parent, { recursive: true, mode: 0o700 });
  const dir = await mkdtemp(path.join(parent, 'run-'));
  const env = { GIT_INDEX_FILE: path.join(dir, 'index') };
  const root = path.join(dir, 'tree');
  await mkdir(root);
  try {
    for (const args of [
      ['fetch', 'origin', 'refs/heads/main:refs/remotes/origin/main'],
      ['read-tree', 'refs/remotes/origin/main'],
      ['checkout-index', '--all', `--prefix=${root.replaceAll('\\', '/')}/`],
    ]) {
      signal.throwIfAborted();
      const result = await runGit(args, cwd, env);
      if (result.code !== 0) throw new Error(`Private export failed: ${args[0]}`);
    }
    const base = await runGit(['write-tree'], cwd, env);
    if (base.code !== 0) throw new Error('Invalid export tree');
    return { root, tree: base.stdout.trim() };
  } catch (error) {
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

// Only retire the process-created tree if every file is represented in the landing.
export async function retireExport(cwd: string, root: string, sha: string, signal: AbortSignal) {
  const dir = path.dirname(root);
  const env = { GIT_INDEX_FILE: path.join(dir, 'index'), GIT_WORK_TREE: root };
  for (const args of [
    ['read-tree', sha],
    ['diff', '--quiet', '--no-ext-diff', sha, '--'],
    ['ls-files', '--others', '-z'],
  ]) {
    signal.throwIfAborted();
    const result = await runGit(args, cwd, env);
    if (result.code !== 0 || result.stdout !== '') return false;
  }
  signal.throwIfAborted();
  await rm(root, { recursive: true, force: true });
  await rm(env.GIT_INDEX_FILE, { force: true });
  return true;
}

export async function advanceCleanMain(cwd: string, sha: string, signal: AbortSignal) {
  for (const [args, expected] of [
    [['symbolic-ref', 'HEAD'], 'refs/heads/main'],
    [['rev-parse', 'refs/remotes/origin/main'], sha],
    [['status', '--porcelain', '--untracked-files=all'], ''],
    [['merge', '--ff-only', '--no-overwrite-ignore', sha], undefined],
  ] as const) {
    signal.throwIfAborted();
    const result = await runGit([...args], cwd);
    if (result.code !== 0 || (expected !== undefined && result.stdout.trim() !== expected))
      return false;
  }
  return true;
}
