import { runReviewCommand } from '@wrongstack/builtin-plugins';
import type { SlashCommand } from '@wrongstack/contracts/types';
import type { SlashCommandContext } from './command-context.js';

export function buildReviewCommand(opts: SlashCommandContext): SlashCommand {
  return {
    name: 'review',
    category: 'Session',
    aliases: ['cr'],
    description: 'Review changed files with Chimera, or query its stored findings.',
    help: [
      '╔═══ Chimera Review ═══╗',
      '',
      'Manually review files changed in this session using the',
      'read-only Chimera subagent (read, grep, glob, tree, index search).',
      '',
      'Usage:',
      '  /review                    Review all changed files (up to 30)',
      '  /review --limit <n>        Raise/lower the file cap (1–200)',
      '  /review --files <substr>   Only review changed files whose path contains <substr>',
      '  /review findings           List stored findings',
      '  /review help               List every findings and reports query',
    ].join('\n'),
    run: (args, ctx) =>
      runReviewCommand(args, ctx, {
        events: opts.events,
        emitCustom: opts.events.emitCustom.bind(opts.events),
      }),
  };
}
