import { computeBlastRadius, type TribunalBlastRadius } from './blast-radius.js';
import {
  type CollectChangesetOptions,
  collectChangeset,
  type TribunalChangeset,
} from './changeset.js';
import { MIN_FAILURE_SCENARIO_CHARS, type TribunalCandidate } from './claims.js';
import type { TribunalGit } from './git.js';
import { EMPTY_TREE_SHA, type ResolvedTribunalTarget } from './target.js';

/**
 * Project-authored review rules. Read from the BASE revision: a changeset
 * that edits its own review rules must not steer the review of itself.
 */
export const TRIBUNAL_RULES_PATH = '.wrongstack/tribunal.md';
const MAX_RULES_BYTES = 6_000;
const MAX_INTENT_CHARS = 6_000;

export interface TribunalContext {
  target: ResolvedTribunalTarget;
  changeset: TribunalChangeset;
  blastRadius: TribunalBlastRadius;
  /** Session goal or PR text supplied by the caller. */
  intent?: string | undefined;
  rules?: string | undefined;
}

async function readBaseRules(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
): Promise<string | undefined> {
  if (target.baseRev === EMPTY_TREE_SHA) return undefined;
  const result = await git(['show', `${target.baseRev}:${TRIBUNAL_RULES_PATH}`]);
  const trimmed = result.code === 0 ? result.stdout.trim() : '';
  return trimmed ? trimmed.slice(0, MAX_RULES_BYTES) : undefined;
}

/** Everything the reviewer needs, gathered deterministically (no model call). */
export async function buildTribunalContext(
  git: TribunalGit,
  target: ResolvedTribunalTarget,
  options: CollectChangesetOptions & { intent?: string | undefined },
): Promise<TribunalContext> {
  const changeset = await collectChangeset(git, target, options);
  const [blastRadius, rules] = await Promise.all([
    computeBlastRadius(git, target, changeset.files),
    readBaseRules(git, target),
  ]);
  return {
    target,
    changeset,
    blastRadius,
    ...(options.intent?.trim() ? { intent: options.intent.trim() } : {}),
    ...(rules ? { rules } : {}),
  };
}

function intentSection(context: TribunalContext): string[] {
  const lines: string[] = [];
  for (const commit of context.target.commits) {
    lines.push(`- ${commit.sha.slice(0, 10)} ${commit.subject}`);
    if (commit.body) lines.push(...commit.body.split('\n').map((l) => `    ${l}`));
  }
  if (context.intent) lines.push(context.intent);
  const text = lines.join('\n');
  if (!text) return [];
  return [
    '## Intent',
    'What the author says this change does. Judge the code against it; a mismatch between intent and code is a finding.',
    '',
    text.length > MAX_INTENT_CHARS
      ? `${text.slice(0, MAX_INTENT_CHARS).replace(/[\uD800-\uDBFF]$/, '')}\n…`
      : text,
    '',
  ];
}

function blastRadiusSection(radius: TribunalBlastRadius): string[] {
  if (radius.symbols.length === 0 && radius.relatedTests.length === 0) return [];
  const lines = ['## Blast radius', ''];
  if (radius.usages.some((u) => u.total > 0)) {
    lines.push(
      'Head-side uses of symbols this change declares or edits, outside the changed files. A changed contract (parameters, return shape, thrown errors, nullability, timing) must hold at each of them.',
      '',
    );
    for (const usage of radius.usages) {
      if (usage.total === 0) continue;
      const more =
        usage.total > usage.references.length ? ` (${usage.total} found, first shown)` : '';
      lines.push(`- \`${usage.symbol}\`${more}`);
      for (const ref of usage.references) lines.push(`    ${ref.file}:${ref.line}  ${ref.text}`);
    }
    lines.push('');
  }
  const unused = radius.usages.filter((u) => u.total === 0).map((u) => `\`${u.symbol}\``);
  if (unused.length > 0) lines.push(`No outside references: ${unused.join(', ')}`, '');
  if (radius.relatedTests.length > 0) {
    lines.push('Tests that pair with the changed sources (unchanged by this changeset):');
    for (const test of radius.relatedTests) lines.push(`- ${test}`);
    lines.push('');
  }
  return lines;
}

function workspaceSection(context: TribunalContext, workspace: 'export' | 'worktree'): string[] {
  return [
    '## Your workspace',
    workspace === 'export'
      ? `Your working directory is an export of the head side (${context.target.label}). Every file there is exactly as the change leaves it; read any of them.`
      : 'Your working directory is the repository working tree, which is the head side of this change.',
    'The diffs above are the change; the left gutter is the head-side line number to cite (removed lines have none). Read the surrounding code, callers and tests before you claim anything: most real defects sit where changed code meets unchanged code.',
    '',
  ];
}

/**
 * Prefixes every hunk line with its head-side line number (`  42 | +…`), so
 * a claim cites the line without counting from the hunk header. Removed
 * lines have no head-side number and get a blank gutter.
 */
export function annotatePatchLines(patch: string): string {
  const out: string[] = [];
  let next: number | null = null;
  for (const line of patch.trimEnd().split('\n')) {
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      next = Number(hunk[1]);
      out.push(line);
      continue;
    }
    const marker = line[0];
    if (next === null || (marker !== '+' && marker !== '-' && marker !== ' ')) {
      out.push(line);
      continue;
    }
    if (marker === '-') {
      out.push(`${' '.repeat(6)}| ${line}`);
      continue;
    }
    out.push(`${String(next).padStart(5)} | ${line}`);
    next++;
  }
  return out.join('\n');
}

export const TRIBUNAL_CANDIDATE_CONTRACT = [
  '## Output contract',
  'Reply with exactly one JSON object and nothing after it:',
  '```json',
  '{"candidates": [{',
  '  "title": "one line naming the defect",',
  '  "file": "repo-relative path of the defective line",',
  '  "line": 42,',
  '  "severity": "critical | high | medium | low",',
  '  "category": "bug | security | performance | type | contract | test | other",',
  '  "failure_scenario": "the concrete input or state, and the wrong result it produces",',
  '  "evidence": "the exact code lines the claim rests on, quoted",',
  '  "suggested_fix": "optional"',
  '}]}',
  '```',
  `- \`failure_scenario\` is mandatory and at least ${MIN_FAILURE_SCENARIO_CHARS} characters. "Could be a problem" is not a scenario; name the input and the wrong output, crash or corrupted state.`,
  '- Report only defects this change introduces or exposes. Style, naming and refactoring wishes are not candidates.',
  '- An empty `{"candidates": []}` is a valid, good answer when you found nothing you can defend.',
  '- Every candidate goes to an independent verifier that reads the code without your reasoning; claims it cannot trace are discarded.',
].join('\n');

/** The reviewer's task: the changeset, its blast radius and the output contract. */
export function buildTribunalReviewerTask(
  context: TribunalContext,
  workspace: 'export' | 'worktree',
): string {
  const { changeset } = context;
  const out: string[] = [
    `# Tribunal review: ${context.target.label}`,
    '',
    `${changeset.files.length} file(s) changed, +${changeset.additions} −${changeset.deletions}.`,
    '',
    ...intentSection(context),
  ];
  if (context.rules) {
    out.push('## Project review rules', '', context.rules, '');
  }
  out.push('## Changes', '');
  for (const file of changeset.files) {
    const from = file.oldPath ? ` (from ${file.oldPath})` : '';
    out.push(`### ${file.path} — ${file.status}${from}, +${file.additions} −${file.deletions}`);
    out.push('```diff', annotatePatchLines(file.patch), '```', '');
  }
  // Paths another session wrote are not part of this change: not even named.
  const notShown = changeset.skipped.filter((s) => s.reason !== 'not_owned');
  if (notShown.length > 0) {
    out.push(
      `Not shown (${notShown.length}): ${notShown
        .slice(0, 30)
        .map((s) => `${s.path} [${s.reason}]`)
        .join(', ')}`,
      '',
    );
  }
  out.push(...blastRadiusSection(context.blastRadius));
  out.push(...workspaceSection(context, workspace));
  out.push(TRIBUNAL_CANDIDATE_CONTRACT);
  return out.join('\n');
}

export const TRIBUNAL_VERDICT_CONTRACT = [
  '## Output contract',
  'Reply with exactly one JSON object and nothing after it, one verdict per claim id:',
  '```json',
  '{"verdicts": [{"id": "C1", "verdict": "confirmed | plausible | refuted", "reason": "what in the code decides it"}]}',
  '```',
  '- `confirmed`: you traced the scenario through the actual code and it produces the claimed wrong result.',
  '- `refuted`: the code prevents it (a guard, a caller contract, a type, an unreachable path), or the claim misreads the code. Name what prevents it.',
  '- `plausible`: the scenario is consistent with the code but depends on something you cannot see (runtime data, an external service).',
  '- Default to `refuted` when the claim does not survive reading the code. Do not confirm a claim because it sounds reasonable.',
].join('\n');

/**
 * The verifier's task: the claims alone — no reviewer reasoning — and the
 * diffs of the files they cite, so it can tell whether the change caused them.
 */
export function buildTribunalVerifierTask(
  context: TribunalContext,
  candidates: readonly TribunalCandidate[],
  workspace: 'export' | 'worktree',
): string {
  const cited = new Set(candidates.map((c) => c.file));
  const out: string[] = [
    `# Tribunal verification: ${context.target.label}`,
    '',
    'A reviewer made the claims below about this change. Check each one against the code yourself. You see the claims, not the reasoning behind them.',
    '',
    '## Claims',
    '',
  ];
  for (const c of candidates) {
    out.push(`### ${c.id}: ${c.title}`);
    out.push(`- location: ${c.file}${c.line ? `:${c.line}` : ''}`);
    out.push(`- severity: ${c.severity}, category: ${c.category}`);
    out.push(`- failure scenario: ${c.failureScenario}`);
    if (c.evidence) out.push('- quoted evidence:', '```', c.evidence, '```');
    out.push('');
  }
  const diffs = context.changeset.files.filter((f) => cited.has(f.path));
  if (diffs.length > 0) {
    out.push('## Changes in the cited files', '');
    for (const file of diffs) {
      out.push(`### ${file.path}`, '```diff', annotatePatchLines(file.patch), '```', '');
    }
  }
  out.push(...workspaceSection(context, workspace));
  out.push(TRIBUNAL_VERDICT_CONTRACT);
  return out.join('\n');
}
