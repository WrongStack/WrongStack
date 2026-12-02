/**
 * `/tribunal` as a slash command any host can register: the CLI/TUI with its
 * terminal, and the WebUI/desktop engine through `command.run`. The host gives
 * it the fleet Director the judges spawn into, the profile paths and the live
 * config; everything else comes from the asking conversation's context.
 */
import * as path from 'node:path';
import {
  createTribunalGit,
  parseTribunalTarget,
  type TribunalTargetSpec,
} from '@wrongstack/builtin-plugins';
import type { Config, SlashCommand } from '@wrongstack/contracts/types';
import { type Director, fileAuthorStorageDir, getFullLog } from '@wrongstack/coordination';
import type { WstackPaths } from '@wrongstack/core/utils';
import { runTribunalReview } from './execution-tribunal.js';
import type { TribunalRunResult, TribunalStage } from './tribunal-types.js';

export const TRIBUNAL_COMMAND_HELP = [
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

/** What `/tribunal` needs from the process running it. */
export interface TribunalCommandHost {
  /** The fleet Director the judges spawn into; null (or absent) when the host has no fleet. */
  ensureReviewDirector?: (() => Promise<Director | null>) | undefined;
  /** The profile paths for the project being reviewed. */
  getPaths: () => WstackPaths | undefined;
  /** The live config; the asking conversation's provider and model are laid over it. */
  getConfig: () => Config | undefined;
  /** Progress lines while the review runs; a host without a terminal leaves it out. */
  onStage?: ((stage: TribunalStage, detail: string) => void) | undefined;
}

/** The slice of the command context `/tribunal` reads. */
interface TribunalCommandContext {
  cwd?: string | undefined;
  session?: { id?: string | undefined } | undefined;
  provider?: { id: string } | undefined;
  model?: string | undefined;
  signal?: AbortSignal | undefined;
}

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
    .filter(
      ([rel, owner]) =>
        owner === sessionId &&
        rel &&
        rel !== '..' &&
        !rel.startsWith('../') &&
        !path.isAbsolute(rel),
    )
    .map(([rel]) => rel);
}

async function repoTopLevel(cwd: string): Promise<string | null> {
  const result = await createTribunalGit(cwd)(['rev-parse', '--show-toplevel']);
  return result.code === 0 ? path.resolve(result.stdout.trim()) : null;
}

export function buildTribunalCommand(host: TribunalCommandHost): SlashCommand {
  // One review per repository at a time: a second one would race the first over
  // the head snapshots, and WebUI tabs can ask concurrently.
  const running = new Set<string>();
  return {
    name: 'tribunal',
    category: 'Session',
    description: 'Review a changeset with an independently verified reviewer (Tribunal).',
    help: TRIBUNAL_COMMAND_HELP,
    async run(args: string, rawCtx) {
      const ctx = (rawCtx ?? {}) as TribunalCommandContext;
      const parsed = parseTribunalArgs(args ?? '');
      if (parsed.words[0] === 'help') return { message: TRIBUNAL_COMMAND_HELP };
      if (parsed.error) return { message: `⚖️ ${parsed.error}\n\n${TRIBUNAL_COMMAND_HELP}` };
      const target = parseTribunalTarget(parsed.words);
      if (!target.ok) return { message: `⚖️ ${target.error}\n\n${TRIBUNAL_COMMAND_HELP}` };

      const paths = host.getPaths();
      if (!paths) return { message: '⚖️ Tribunal cannot locate the WrongStack data directory.' };
      const cwd = ctx.cwd ?? paths.projectRoot;
      const repoRoot = await repoTopLevel(cwd);
      if (!repoRoot) return { message: `⚖️ ${cwd} is not inside a git repository.` };
      const runKey = repoRoot.toLowerCase();
      if (running.has(runKey)) {
        return {
          message:
            '⚖️ A Tribunal review of this repository is already running. Wait for its report.',
        };
      }

      // Claimed before the first await below, so two requests cannot both pass the check.
      running.add(runKey);
      try {
        const sessionId = ctx.session?.id ?? 'unknown-session';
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

        const director = await host.ensureReviewDirector?.();
        if (!director) {
          return {
            message: '⚖️ Tribunal needs the agent fleet, which is not available in this host.',
          };
        }
        const live = host.getConfig();
        if (!live) return { message: '⚖️ Tribunal cannot read the engine configuration.' };
        const config = {
          ...live,
          ...(ctx.provider?.id ? { provider: ctx.provider.id } : {}),
          ...(ctx.model ? { model: ctx.model } : {}),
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
          ...(host.onStage ? { onStage: host.onStage } : {}),
        });
        return { message: result.markdown, metadata: { tribunal: tribunalMetadata(result) } };
      } finally {
        running.delete(runKey);
      }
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
