import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import * as path from 'node:path';
import type { SlashCommand } from '@wrongstack/contracts/types';
import type { SlashCommandContext } from './command-context.js';

/** Verbs that read and answer at once. */
const READS = new Set([
  'list',
  'show',
  'validate',
  'runs',
  'logs',
  'pending',
  'where',
  'trusted',
  'armed',
  'history',
  'cancel',
  'pause',
]);
/** Verbs that drive a run until it ends: they run in the background, not in the prompt. */
const DRIVES = new Set(['run', 'resume', 'approve', 'retry']);
const BOOLEAN_FLAGS = new Set(['json', 'yes']);

export function parseSlashArgs(text: string): {
  positional: string[];
  flags: Record<string, string | boolean>;
} {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i] as string;
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const name = token.slice(2);
    const next = tokens[i + 1];
    if (!BOOLEAN_FLAGS.has(name) && next !== undefined && !next.startsWith('--')) {
      flags[name] = next;
      i += 1;
    } else flags[name] = true;
  }
  return { positional, flags };
}

const HELP = [
  'Usage: /loom [list|runs|pending|logs <run-id>|show <ref>|validate <ref>|where]',
  '       /loom run <ref> [name=value ...] | resume <run-id> | approve <run-id> <choice>',
  '       /loom retry <run-id> [--node <id>] | cancel <run-id> | pause <run-id>',
  '',
  'Loom pipelines. Runs started here drive in the background; follow them with',
  '/loom runs and /loom logs <run-id>, or in the WebUI Loom view. Tool grants for',
  'script nodes (--allow) are given on `wstack loom` itself, never here.',
].join('\n');

export function buildLoomCommand(opts: SlashCommandContext): SlashCommand {
  return {
    name: 'loom',
    category: 'Agent',
    argsHint: '[list|runs|pending|run <ref>|approve <run-id> <choice>|…]',
    description: 'Loom pipelines: list, run, follow and approve runs.',
    help: HELP,
    async run(args: string) {
      const { positional, flags } = parseSlashArgs(args);
      const verb = positional[0] ?? 'runs';
      if (verb === 'help') return { message: HELP };
      if ('allow' in flags) {
        return {
          message:
            '/loom does not take --allow: grant script-node capabilities with `wstack loom run … --allow <caps>` or the Loom view.',
        };
      }
      if (!opts.paths) return { message: 'Loom needs the project paths, which this host lacks.' };
      if (READS.has(verb)) {
        const out: string[] = [];
        const { loomCmd } = await import('../subcommands/handlers/loom.js');
        const code = await loomCmd(positional, {
          renderer: { write: (text: string) => void out.push(text) },
          paths: opts.paths,
          projectRoot: opts.projectRoot,
          cwd: opts.cwd,
          flags,
        } as never);
        const text = out.join('').trimEnd();
        return { message: text || (code === 0 ? 'Done.' : `wstack loom ${verb} exited ${code}`) };
      }
      if (!DRIVES.has(verb)) return { message: HELP };
      const { resolveWstackCommand } = await import('@wrongstack/loom');
      const wstack = resolveWstackCommand();
      const logs = path.join(opts.paths.projectDir, 'loom', 'drivers');
      mkdirSync(logs, { recursive: true });
      const logFile = path.join(logs, `slash-${Date.now()}-${verb}.log`);
      const extra = Object.entries(flags).flatMap(([name, value]) =>
        value === true ? [`--${name}`] : [`--${name}`, String(value)],
      );
      const fd = openSync(logFile, 'w');
      try {
        const child = spawn(wstack.command, [...wstack.prefix, 'loom', ...positional, ...extra], {
          cwd: opts.projectRoot,
          env: process.env,
          stdio: ['ignore', fd, fd],
          windowsHide: true,
        });
        child.unref();
      } catch (err) {
        return { message: `Could not start wstack loom ${verb}: ${(err as Error).message}` };
      } finally {
        closeSync(fd);
      }
      return {
        message: [
          `Started \`wstack loom ${positional.join(' ')}\` in the background.`,
          'Follow it with /loom runs and /loom logs <run-id>.',
          `Its output: ${logFile}`,
        ].join('\n'),
      };
    },
  };
}
