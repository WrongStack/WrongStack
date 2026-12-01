import * as path from 'node:path';
import {
  createTribunalGit,
  parseTribunalTarget,
  type TribunalTargetSpec,
} from '@wrongstack/builtin-plugins';
import type { SlashCommand } from '@wrongstack/contracts/types';
import { fileAuthorStorageDir, getFullLog } from '@wrongstack/coordination';
import type { Context } from '@wrongstack/core/agent';
import {
  runTribunalReview,
  type TribunalRunResult,
  type TribunalStage,
} from '@wrongstack/runtime/tribunal';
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

/**
 * Repo-relative paths whose latest recorded author is this session. The log
 * stores paths relative to the project root it was written for (or absolute),
 * with the same session id the agent context carries.
 */
export async function sessionOwnedPaths(
  storage: { globalRoot: string; projectSlug: string; projectRoot: string },
  repoRoot: string,
  sessionId: string,
): Promise<string[]> {
  const log = await getFullLog({
    storageDir: fileAuthorStorageDir(storage),
    projectRoot: storage.projectRoot,
  }).catch(() => ({ projectRoot: storage.projectRoot, entries: [] }));
  const base = log.projectRoot || storage.projectRoot;
  const latest = new Map<string, string | undefined>();
  for (const entry of log.entries) {
    const rel = path.relative(repoRoot, path.resolve(base, entry.filePath)).replaceAll('\\', '/');
    latest.set(rel, entry.sessionId);
  }
  return [...latest]
    .filter(([rel, owner]) => owner === sessionId && rel && !rel.startsWith('..'))
    .map(([rel]) => rel);
}

async function repoTopLevel(cwd: string): Promise<string | null> {
  const result = await createTribunalGit(cwd)(['rev-parse', '--show-toplevel']);
  return result.code === 0 ? path.resolve(result.stdout.trim()) : null;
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
      const paths = opts.paths;
      if (!paths) return { message: '⚖️ Tribunal cannot locate the WrongStack data directory.' };
      const repoRoot = await repoTopLevel(ctx.cwd);
      if (!repoRoot) return { message: `⚖️ ${ctx.cwd} is not inside a git repository.` };

      let spec: TribunalTargetSpec = target.spec;
      if (spec.kind === 'session') {
        const owned = await sessionOwnedPaths(paths, repoRoot, sessionId);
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
      // A signal already aborted belongs to an earlier interrupted turn, not to this command.
      const signal = ctx.signal && !ctx.signal.aborted ? ctx.signal : undefined;
      const result = await runTribunalReview({
        director,
        config,
        cwd: repoRoot,
        projectDir: paths.projectDir,
        sessionId,
        spec,
        persist: parsed.persist,
        ...(parsed.showPlausible !== undefined ? { showPlausible: parsed.showPlausible } : {}),
        ...(parsed.maxFindings !== undefined ? { maxFindings: parsed.maxFindings } : {}),
        ...(signal ? { signal } : {}),
        onStage,
      });
      return { message: result.markdown, metadata: { tribunal: tribunalMetadata(result) } };
    },
  };
}

/**
 * The structured run, for `wstack --output-json "/tribunal …"` (scripts and the
 * review benchmark): every finding with its evidence tier, and the claims no
 * verifier judged, so reviewer-only and verified recall come from one run.
 */
export function tribunalMetadata(result: TribunalRunResult): Record<string, unknown> {
  return {
    status: result.status,
    reportId: result.reportId,
    target: result.targetLabel,
    filesReviewed: result.filesReviewed,
    candidates: result.candidates,
    rejectedCandidates: result.rejectedCandidates,
    verdicts: result.verdicts,
    anchorFailures: result.anchorFailures,
    reviewerModel: result.reviewerModel,
    verifierModel: result.verifierModel,
    inputTokens: result.inputTokens,
    outputTokens: result.outputTokens,
    costUsd: result.costUsd,
    durationMs: result.durationMs,
    failureReason: result.failureReason,
    warnings: result.warnings,
    findings: result.findings.map((f) => ({
      file: f.location?.file,
      line: f.location?.line,
      tier: f.evidence?.tier,
      severity: f.severity,
      category: f.category,
      title: f.title,
    })),
    claims: result.claims.map((c) => ({
      file: c.file,
      line: c.line,
      severity: c.severity,
      category: c.category,
      title: c.title,
      verdict: c.verdict ?? null,
    })),
    unjudged: result.unjudged.map((c) => ({
      file: c.file,
      line: c.line,
      severity: c.severity,
      title: c.title,
    })),
  };
}
