import type { SlashCommand } from '@wrongstack/contracts/types';
import type { SlashCommandContext } from './command-context.js';
import {
  chatCommand,
  flagArgs,
  type LoomChatDeps,
  launchLoomBackground,
  startRun,
} from './loom-chat.js';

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
  const tokens = tokenize(text);
  const positional: string[] = [];
  const flags: Record<string, string | boolean> = Object.create(null);
  let endOfFlags = false;
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i] as string;
    if (!endOfFlags && token === '--') {
      endOfFlags = true;
      continue;
    }
    if (endOfFlags || !token.startsWith('--')) {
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

/**
 * Whitespace splitting that respects single/double quotes, so chat input can
 * carry values with spaces — a JSON inputs document or a `name=two words`
 * pair — without a shell around the slash command. Unquoted tokens parse
 * exactly as before.
 */
function tokenize(text: string): string[] {
  const out: string[] = [];
  let current = '';
  let quoted: '"' | "'" | null = null;
  let started = false;
  for (const ch of text.trim()) {
    if (quoted) {
      if (ch === quoted) {
        quoted = null;
        continue;
      }
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quoted = ch;
      started = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current || started) {
        out.push(current);
        current = '';
        started = false;
      }
      continue;
    }
    current += ch;
    started = true;
  }
  if (current || started) out.push(current);
  return out;
}

const HELP = [
  'Usage: /loom [list|runs|pending|logs <run-id>|show <ref>|validate <ref>|where]',
  '       /loom run <ref> [name=value ...] [--inputs-json \'{"k":1}\' | --inputs-file <path>]',
  '       /loom resume <run-id> | approve <run-id> <choice> | retry <run-id> [--node <id>]',
  '       /loom cancel <run-id> | pause <run-id>',
  '       /loom chat [list] | chat status <run-id> | chat approve [<run-id>] <choice>',
  '',
  'Loom pipelines. Project-wide verbs answer for the whole project; `chat` scopes',
  'to this conversation. In a chat session, /loom run returns the run id up front',
  'and the run registers a moment later; follow runs with /loom chat, /loom runs',
  'and /loom logs <run-id>, or in the WebUI Loom view. Tool grants for script',
  'nodes (--allow) are given on `wstack loom` itself, never here.',
].join('\n');

export function buildLoomCommand(opts: SlashCommandContext, deps: LoomChatDeps = {}): SlashCommand {
  return {
    name: 'loom',
    category: 'Agent',
    argsHint: '[list|runs|pending|run <ref>|chat [list|status|approve]|…]',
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
      if (verb === 'chat') {
        return { message: await chatCommand(opts, positional.slice(1), flags, deps) };
      }
      if (verb === 'run') {
        return {
          message: await startRun(
            opts,
            { ref: positional[1], pairs: positional.slice(2), flags },
            deps,
          ),
        };
      }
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
      return {
        message: await launchLoomBackground(
          opts,
          { verb, argv: [...positional, ...flagArgs(flags)], label: positional.join(' ') },
          deps,
        ),
      };
    },
  };
}
