import { randomUUID } from 'node:crypto';
import {
  type ChimeraFinding,
  type ChimeraFindingOrigin,
  computeFindingFingerprint,
  type FindingCategory,
  type FindingEvidenceTier,
  type FindingSeverity,
} from '../review-finding-types.js';

/**
 * A reviewer's claim. Every candidate must name a concrete failure scenario —
 * an input or state and the wrong outcome it produces — or it is rejected
 * before the verifier ever sees it.
 */
export interface TribunalCandidate {
  id: string;
  title: string;
  file: string;
  line?: number | undefined;
  severity: FindingSeverity;
  category: FindingCategory;
  failureScenario: string;
  /** Code the claim rests on, quoted from the head side. */
  evidence?: string | undefined;
  suggestedFix?: string | undefined;
}

export type TribunalVerdictKind = 'confirmed' | 'plausible' | 'refuted';

export interface TribunalVerdict {
  id: string;
  verdict: TribunalVerdictKind;
  reason: string;
}

export interface TribunalRejectedCandidate {
  index: number;
  reason: string;
  title?: string | undefined;
}

export interface ParsedCandidates {
  candidates: TribunalCandidate[];
  rejected: TribunalRejectedCandidate[];
  /** False when no JSON object with a `candidates` array was found at all. */
  structured: boolean;
}

export interface ParsedVerdicts {
  verdicts: Map<string, TribunalVerdict>;
  structured: boolean;
}

export const MIN_FAILURE_SCENARIO_CHARS = 30;
const MAX_TITLE_CHARS = 200;
const MAX_TEXT_CHARS = 4_000;

const SEVERITIES = new Set<FindingSeverity>(['critical', 'high', 'medium', 'low']);
const CATEGORIES = new Set<FindingCategory>([
  'bug',
  'security',
  'performance',
  'type',
  'contract',
  'test',
  'other',
]);
const VERDICTS = new Set<TribunalVerdictKind>(['confirmed', 'plausible', 'refuted']);

/** Every balanced top-level `{…}` in `text`, string-literal aware. */
function balancedObjects(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      if (depth > 0) inString = true;
    } else if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start >= 0) out.push(text.slice(start, i + 1));
    }
  }
  return out;
}

/** The last JSON object in a model reply that carries an array under `key`. */
export function extractJsonWithArray(text: string, key: string): Record<string, unknown> | null {
  const fenced = [...text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g)]
    .map((m) => m[1] ?? '')
    .reverse();
  const sources = [...fenced, text];
  for (const source of sources) {
    const objects = balancedObjects(source).reverse();
    for (const raw of objects) {
      try {
        const parsed: unknown = JSON.parse(raw);
        if (
          parsed &&
          typeof parsed === 'object' &&
          Array.isArray((parsed as Record<string, unknown>)[key])
        ) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        /* not JSON; try the next object */
      }
    }
  }
  return null;
}

/** Trimmed string capped at `max` UTF-16 units, never ending on the high half of a pair. */
const str = (value: unknown, max = MAX_TEXT_CHARS): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length <= max) return trimmed;
  const last = trimmed.charCodeAt(max - 1);
  return trimmed.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
};

function pick(item: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) if (item[key] !== undefined) return item[key];
  return undefined;
}

/** Parses the reviewer's `{"candidates": [...]}` reply, rejecting claims without a scenario. */
export function parseTribunalCandidates(text: string): ParsedCandidates {
  const root = extractJsonWithArray(text, 'candidates');
  if (!root) return { candidates: [], rejected: [], structured: false };
  const candidates: TribunalCandidate[] = [];
  const rejected: TribunalRejectedCandidate[] = [];
  const items = root['candidates'] as unknown[];
  for (const [index, raw] of items.entries()) {
    if (!raw || typeof raw !== 'object') {
      rejected.push({ index, reason: 'not an object' });
      continue;
    }
    const item = raw as Record<string, unknown>;
    const title = str(item['title'], MAX_TITLE_CHARS);
    const file = str(pick(item, 'file', 'path'), 1_000)
      ?.replaceAll('\\', '/')
      .replace(/^\.\//, '');
    const scenario = str(pick(item, 'failure_scenario', 'failureScenario'));
    if (!title) {
      rejected.push({ index, reason: 'missing title' });
      continue;
    }
    if (!file) {
      rejected.push({ index, reason: 'missing file', title });
      continue;
    }
    if (!scenario || scenario.length < MIN_FAILURE_SCENARIO_CHARS) {
      rejected.push({ index, reason: 'missing or too-short failure_scenario', title });
      continue;
    }
    const severity = String(item['severity'] ?? '').toLowerCase() as FindingSeverity;
    const category = String(item['category'] ?? 'other').toLowerCase() as FindingCategory;
    const lineValue = Number(item['line']);
    candidates.push({
      id: `C${candidates.length + 1}`,
      title,
      file,
      ...(Number.isInteger(lineValue) && lineValue > 0 ? { line: lineValue } : {}),
      severity: SEVERITIES.has(severity) ? severity : 'medium',
      category: CATEGORIES.has(category) ? category : 'other',
      failureScenario: scenario,
      ...(str(item['evidence']) ? { evidence: str(item['evidence']) } : {}),
      ...(str(pick(item, 'suggested_fix', 'suggestedFix'))
        ? { suggestedFix: str(pick(item, 'suggested_fix', 'suggestedFix')) }
        : {}),
    });
  }
  return { candidates, rejected, structured: true };
}

/** Parses the verifier's `{"verdicts": [...]}` reply; unknown ids and verdicts are dropped. */
export function parseTribunalVerdicts(text: string, knownIds: ReadonlySet<string>): ParsedVerdicts {
  const root = extractJsonWithArray(text, 'verdicts');
  const verdicts = new Map<string, TribunalVerdict>();
  if (!root) return { verdicts, structured: false };
  for (const raw of root['verdicts'] as unknown[]) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = str(item['id'], 20);
    const verdict = String(item['verdict'] ?? '').toLowerCase() as TribunalVerdictKind;
    if (!id || !knownIds.has(id) || !VERDICTS.has(verdict) || verdicts.has(id)) continue;
    verdicts.set(id, { id, verdict, reason: str(item['reason']) ?? '' });
  }
  return { verdicts, structured: true };
}

export interface JudgedCandidate {
  candidate: TribunalCandidate;
  /** Absent when the verifier never judged this candidate. */
  verdict?: TribunalVerdict | undefined;
}

/** Evidence tier from a verdict; refuted and unjudged claims have none. */
export function evidenceTierOf(verdict: TribunalVerdict | undefined): FindingEvidenceTier | null {
  if (verdict?.verdict === 'confirmed') return 'confirmed';
  if (verdict?.verdict === 'plausible') return 'plausible';
  return null;
}

const SEVERITY_RANK: Record<FindingSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const TIER_RANK: Record<FindingEvidenceTier, number> = { proven: 0, confirmed: 1, plausible: 2 };

/**
 * Store findings for the judged claims that survived: refuted and unjudged
 * claims never become findings. Ordered by evidence, then severity.
 */
export function toTribunalFindings(
  judged: readonly JudgedCandidate[],
  origin: ChimeraFindingOrigin,
  options: { verifierModel?: string | undefined; now?: Date | undefined } = {},
): ChimeraFinding[] {
  const createdAt = (options.now ?? new Date()).toISOString();
  const findings: ChimeraFinding[] = [];
  for (const { candidate, verdict } of judged) {
    const tier = evidenceTierOf(verdict);
    if (!tier) continue;
    findings.push({
      id: randomUUID(),
      fingerprint: computeFindingFingerprint(candidate.file, candidate.line, candidate.title),
      severity: candidate.severity,
      source: 'tribunal',
      location: { file: candidate.file, ...(candidate.line ? { line: candidate.line } : {}) },
      category: candidate.category,
      confidence: tier === 'plausible' ? 'medium' : 'high',
      evidence: {
        tier,
        failureScenario: candidate.failureScenario,
        ...(options.verifierModel ? { verifierModel: options.verifierModel } : {}),
        ...(verdict?.reason ? { verdictReason: verdict.reason } : {}),
      },
      title: candidate.title,
      description: candidate.evidence
        ? `${candidate.failureScenario}\n\nEvidence:\n${candidate.evidence}`
        : candidate.failureScenario,
      ...(candidate.suggestedFix ? { suggestedFix: candidate.suggestedFix } : {}),
      createdAt,
      status: 'active',
      originReport: origin,
    });
  }
  return findings.sort(
    (a, b) =>
      TIER_RANK[a.evidence?.tier ?? 'plausible'] - TIER_RANK[b.evidence?.tier ?? 'plausible'] ||
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity],
  );
}
