import * as path from 'node:path';
import { type LinkedModules, linkWorkspaceModules } from '@wrongstack/worktree';
import { tokenizeCommand } from './command-tokens.js';

/** The part of a verifier's outcome that matters here. */
interface Outcome {
  ok: boolean;
  reason?: string;
  command?: { passed: boolean; note: string } | undefined;
  review?: string | undefined;
}

/** Programs that only read what is installed. */
const READ_ONLY_PROGRAMS = new Set([
  'node',
  'tsc',
  'vitest',
  'jest',
  'mocha',
  'eslint',
  'biome',
  'cd',
]);
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const SCRIPT_COMMANDS = new Set(['test', 't', 'run', 'run-script']);

/**
 * Whether a command surely installs nothing itself. Through the links an
 * install would write into the project, so anything unknown is a "no".
 */
function keepsModules(command: string): boolean {
  if (/[`\n]|\$\(/.test(command)) return false;
  return command.split(/&&|\|\||[;|&]/).every((part) => {
    const words = (tokenizeCommand(part.trim()) ?? []).filter((word) => !/^\w+=/.test(word));
    const program = path.basename(words[0] ?? '').replace(/\.(?:exe|cmd)$/i, '');
    if (READ_ONLY_PROGRAMS.has(program)) return true;
    const subcommand = words.slice(1).find((word) => !word.startsWith('-'));
    return PACKAGE_MANAGERS.has(program) && SCRIPT_COMMANDS.has(subcommand ?? '');
  });
}

/** The project a managed worktree belongs to. */
function projectOf(cwd: string): string | undefined {
  const marker = `${path.sep}${path.join('.wrongstack', 'worktrees')}${path.sep}`;
  const at = path.resolve(cwd).lastIndexOf(marker);
  return at > 0 ? path.resolve(cwd).slice(0, at) : undefined;
}

/**
 * Run a verification command so that it sees the workspace packages of the
 * task. A worktree has no `node_modules`; Node then finds the project's, and
 * its links lead to the packages of the MAIN checkout. The command would pass
 * on a package that the task broke.
 *
 * Where that cannot be prevented, a pass proves nothing: the work is kept and
 * waits for a person.
 */
export async function withWorkspacePackages(
  command: string,
  cwd: string,
  run: () => Promise<Outcome>,
): Promise<Outcome> {
  const project = projectOf(cwd);
  // Undefined: no workspace, or the worker installed the packages here.
  const links = project
    ? await linkWorkspaceModules(cwd, project).catch(() => undefined)
    : undefined;
  if (!links) return run();
  if (!keepsModules(command)) {
    await links.release();
    const outcome = await run();
    return outcome.ok && outcome.command?.passed !== false
      ? unproven(command, 'it may have tested workspace packages of the main checkout')
      : outcome;
  }
  let outcome: Outcome;
  try {
    outcome = await run();
  } finally {
    await links.release();
  }
  const absent = describeAbsent(links);
  // What failed may be the absent files and not the work.
  return outcome.ok || !absent ? outcome : unproven(command, absent);
}

function unproven(command: string, why: string): Outcome {
  const note = `\`${command}\` proves nothing here: ${why}.`;
  return { ok: true, command: { passed: false, note }, review: note };
}

function describeAbsent({ missing, unbuilt }: LinkedModules): string {
  const list = (names: string[]) =>
    names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
  return [
    missing.length ? `not installed in the project: ${list(missing)}` : '',
    unbuilt.length ? `not built in this worktree: ${list(unbuilt)}` : '',
  ]
    .filter(Boolean)
    .join('; ');
}
