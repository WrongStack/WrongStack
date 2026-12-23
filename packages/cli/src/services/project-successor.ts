import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { cliSpawnArgs } from '@wrongstack/core/utils';

export interface ProjectSuccessor {
  root: string;
  name: string;
}

let scheduled: ProjectSuccessor | undefined;

/**
 * Open another project once this process has shut its own down.
 *
 * Config, hooks, MCP servers, memory, skills and permissions are all bound to
 * the project a process boots in. A clean boot is the only move that takes
 * every one of them along, so the new project never runs under the old one's.
 */
export function scheduleProjectSuccessor(target: ProjectSuccessor): void {
  scheduled = target;
}

async function cliEntry(): Promise<string> {
  try {
    const packageJson = createRequire(import.meta.url).resolve('@wrongstack/cli/package.json');
    const entry = path.join(path.dirname(packageJson), 'dist', 'index.js');
    await fs.access(entry);
    return entry;
  } catch {
    return process.argv[1] ?? '';
  }
}

/**
 * Run the scheduled successor in this terminal and resolve to its exit code;
 * undefined when none was scheduled. The parent stays behind, idle, because a
 * shell takes the terminal back as soon as the process it started is gone.
 */
export async function runProjectSuccessor(): Promise<number | undefined> {
  const target = scheduled;
  scheduled = undefined;
  if (!target) return undefined;
  const args = ['--tui', '--no-interactive'];
  if (process.argv.includes('--from-agora')) args.push('--from-agora');
  const spawnArgs = cliSpawnArgs(await cliEntry(), args);
  // Paused or not, an open stdin keeps taking keys from the successor (all of
  // them on Windows, some on Linux). Closing it hands the keyboard over.
  process.stdin.destroy();
  // Ctrl+C reaches both processes; the successor decides what it means.
  const ignore = (): void => {};
  process.on('SIGINT', ignore);
  try {
    return await new Promise<number>((resolve) => {
      const child = spawn(process.execPath, spawnArgs, { cwd: target.root, stdio: 'inherit' });
      child.once('error', (error: Error) => {
        process.stderr.write(`Could not open ${target.name}: ${error.message}\n`);
        resolve(1);
      });
      child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
  } finally {
    process.off('SIGINT', ignore);
  }
}
