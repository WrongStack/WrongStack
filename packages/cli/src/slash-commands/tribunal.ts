import * as path from 'node:path';
import { parseTribunalTarget, type TribunalTargetSpec } from '@wrongstack/builtin-plugins';
import type { SlashCommand } from '@wrongstack/contracts/types';
import { fileAuthorStorageDir, getFullLog } from '@wrongstack/coordination';
import type { Context } from '@wrongstack/core/agent';
import { projectSlug } from '@wrongstack/core/utils';
import { runTribunalReview, type TribunalStage } from '@wrongstack/runtime/tribunal';
import type { SlashCommandContext } from './command-context.js';

const HELP = [
  '╔═══ Tribunal ═══╗',
  '',
  'Reviews one changeset with a reviewer, then has every claim judged by an',
  'independent verifier on another model. Only claims the verifier confirms',
  'are listed. Runs in the foreground and can take a few minutes.',
  '',
  'Targets:',
  '  /tribunal                  Files this session wrote (working tree vs HEAD)',
  '  /tribunal staged           The index vs HEAD',
  '  /tribunal <rev>            One commit vs its parent',
  '  /tribunal <a>..<b>         A commit range (a...b: from their merge base)',
  '  /tribunal branch <base>    Everything HEAD adds over <base>',
  '',
  'Flags:',
  '  --plausible                Also list claims the verifier could not refute',
  '  --max <n>                  Show at most n findings (default 10)',
  '  --no-save                  Do not write the report/findings to the store',
  '',
  'Config: extensions.tribunal.{reviewerModel, verifierModel, fallbackModels,',
  '        maxFiles, maxFindings, showPlausible}',
].join('\n');

interface ParsedArgs {
  words: string[];
  showPlausible?: boolean | undefined;
  maxFindings?: number | undefined;
  persist: boolean;
  error?: string | undefined;
}

export function parseTribunalArgs(args: string): ParsedArgs {
  const tokens = args.trim().split(/\s+/).filter(Boolean);
  const out: ParsedArgs = { words: [], persist: true };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as string;
    if (token === '--plausible') out.showPlausible = true;
    else if (token === '--no-save') out.persist = false;
    else if (token === '--max') {
      const n = Number(tokens[++i]);
      if (!Number.isInteger(n) || n < 1) return { ...out, error: '--max needs a positive integer' };
      out.maxFindings = n;
    } else out.words.push(token);
  }
  return out;
}

/** Repo-relative paths whose latest recorded author is this session. */
async function sessionOwnedPaths(
  globalRoot: string,
  cwd: string,
  sessionId: string,
): Promise<string[]> {
  const log = await getFullLog({
    storageDir: fileAuthorStorageDir({ globalRoot, projectSlug: projectSlug(cwd) }),
    projectRoot: cwd,
  }).catch(() => ({ entries: [] }));
  const latest = new Map<string, string | undefined>();
  for (const entry of log.entries) {
    const abs = path.resolve(cwd, entry.filePath);
    latest.set(path.relative(cwd, abs).replaceAll('\\', '/'), entry.sessionId);
  }
  return [...latest]
    .filter(([rel, owner]) => owner === sessionId && !rel.startsWith('..'))
    .map(([rel]) => rel);
}

export function buildTribunalCommand(opts: SlashCommandContext): SlashCommand {
  return {
    name: 'tribunal',
    category: 'Session',
    description: 'Review a changeset with an independently verified reviewer (Tribunal).',
    help: HELP,
    async run(args: string, ctx: Context) {
      const parsed = parseTribunalArgs(args ?? '');
      if (parsed.words[0] === 'help') return { message: HELP };
      if (parsed.error) return { message: `⚖️ ${parsed.error}\n\n${HELP}` };
      const target = parseTribunalTarget(parsed.words);
      if (!target.ok) return { message: `⚖️ ${target.error}\n\n${HELP}` };

      const director = await opts.ensureReviewDirector?.();
      if (!director) {
        return {
          message: '⚖️ Tribunal needs the agent fleet, which is not available in this host.',
        };
      }
      const sessionId = ctx.session?.id ?? 'unknown-session';
      const cwd = ctx.cwd;
      const globalRoot = opts.paths?.globalRoot;
      if (!globalRoot)
        return { message: '⚖️ Tribunal cannot locate the WrongStack data directory.' };

      let spec: TribunalTargetSpec = target.spec;
      if (spec.kind === 'session') {
        const owned = await sessionOwnedPaths(globalRoot, cwd, sessionId);
        if (owned.length === 0) {
          return {
            message:
              '⚖️ This session has not written any files. Name a target instead: `/tribunal staged`, `/tribunal HEAD`, `/tribunal main..HEAD` or `/tribunal branch origin/main`.',
          };
        }
        spec = { kind: 'session', paths: owned };
      }

      const live = opts.configStore.get();
      const config = { ...live, provider: ctx.provider.id, model: ctx.model };
      const onStage = (stage: TribunalStage, detail: string): void => {
        opts.renderer.writeInfo(`⚖️ ${stage}: ${detail}`);
      };
      const result = await runTribunalReview({
        director,
        config,
        cwd,
        projectDir: path.join(globalRoot, 'projects', projectSlug(cwd)),
        sessionId,
        spec,
        persist: parsed.persist,
        ...(parsed.showPlausible !== undefined ? { showPlausible: parsed.showPlausible } : {}),
        ...(parsed.maxFindings !== undefined ? { maxFindings: parsed.maxFindings } : {}),
        ...(ctx.signal ? { signal: ctx.signal } : {}),
        onStage,
      });
      return { message: result.markdown };
    },
  };
}
