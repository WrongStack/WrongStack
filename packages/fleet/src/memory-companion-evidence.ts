import type { MemoryEvidenceSnapshot } from '@wrongstack/sage';

export { type MemoryEvidenceSnapshot, snapshotMemoryEvidence } from '@wrongstack/sage';

export interface MemoryCompanionClaim {
  /** A literal sentence-length slice of the historical claim text. */
  claim: string;
  verdict: 'supported' | 'unsupported' | 'unchecked';
  evidence: Array<{ path: string; quote: string }>;
}

export interface MemoryCompanionVerdict {
  verdict:
    | 'supported'
    | 'partially-supported'
    | 'outdated'
    | 'contradicted'
    | 'unverifiable'
    | 'irrelevant';
  summary: string;
  evidence: Array<{ path: string; quote: string }>;
  claims?: MemoryCompanionClaim[];
}

const SOURCE_BACKED_VERDICTS = ['supported', 'partially-supported', 'outdated', 'contradicted'];

/** Sentence-ish slices of a historical claim; a multi-sentence memory bundles several claims. */
function claimSlices(historicalClaim: string): string[] {
  return historicalClaim
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function normalizeEvidencePath(p: string): string {
  return p.replaceAll('\\', '/').replace(/^\.\//, '').trim();
}

function quoteMatchesText(fileText: string, quote: string): boolean {
  if (fileText.includes(quote)) return true;
  if (fileText.includes('\r\n') || quote.includes('\r\n')) {
    return fileText.replaceAll('\r\n', '\n').includes(quote.replaceAll('\r\n', '\n'));
  }
  return false;
}

function extractJsonVerdict(raw: string): unknown {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to fenced or balanced object extraction.
  }
  for (const match of raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    const body = match[1]?.trim();
    if (!body) continue;
    try {
      return JSON.parse(body);
    } catch {
      // Try next block.
    }
  }
  const endIndices: number[] = [];
  for (let i = raw.length - 1; i >= 0; i--) {
    if (raw[i] === '}') endIndices.push(i);
  }
  for (const end of endIndices) {
    let depth = 0;
    let inString = false;
    for (let i = end; i >= 0; i--) {
      const ch = raw[i];
      if (ch === '"') {
        let backslashes = 0;
        while (i - 1 - backslashes >= 0 && raw[i - 1 - backslashes] === '\\') backslashes++;
        if (backslashes % 2 === 0) inString = !inString;
        continue;
      }
      if (inString) continue;
      if (ch === '}') depth++;
      else if (ch === '{') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(raw.slice(i, end + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return undefined;
}

export function parseMemoryCompanionVerdict(
  raw: string,
  snapshot: MemoryEvidenceSnapshot,
  historicalClaim?: string,
): MemoryCompanionVerdict | undefined {
  try {
    if (!raw || raw.length > 8000) return;
    const parsed = extractJsonVerdict(raw);
    if (!parsed || typeof parsed !== 'object') return;
    const value = parsed as Partial<MemoryCompanionVerdict>;
    if (
      !value.verdict ||
      ![...SOURCE_BACKED_VERDICTS, 'unverifiable', 'irrelevant'].includes(value.verdict) ||
      typeof value.summary !== 'string' ||
      !value.summary.trim() ||
      value.summary.length > 600
    )
      return;
    const evidenceInput =
      value.evidence === undefined &&
      (value.verdict === 'unverifiable' || value.verdict === 'irrelevant')
        ? []
        : value.evidence;
    if (!Array.isArray(evidenceInput) || evidenceInput.length > 4) return;
    const normalizedEvidence: Array<{ path: string; quote: string }> = [];
    for (const e of evidenceInput) {
      if (
        !e ||
        typeof e.path !== 'string' ||
        typeof e.quote !== 'string' ||
        e.quote.trim().length < 12 ||
        e.quote.length > 400
      )
        return;
      const targetPath = normalizeEvidencePath(e.path);
      const matched = snapshot.files.find(
        (f) =>
          (f.path === e.path || normalizeEvidencePath(f.path) === targetPath) &&
          quoteMatchesText(f.text, e.quote),
      );
      if (!matched) return;
      normalizedEvidence.push({ path: matched.path, quote: e.quote });
    }
    if (SOURCE_BACKED_VERDICTS.includes(value.verdict) && normalizedEvidence.length === 0) return;
    const claims = validateClaims(value.claims, snapshot, historicalClaim);
    if (!claims) return;
    const verdict = enforceClaimCoverage(value.verdict, claims, historicalClaim);
    return {
      verdict,
      summary: value.summary,
      evidence: normalizedEvidence,
      ...(claims.length ? { claims } : {}),
    };
  } catch {
    return;
  }
}

/**
 * Claim entries must cite literal slices of the historical claim with source-backed
 * quotes; a malformed or fabricated slice invalidates the whole report.
 */
function validateClaims(
  input: unknown,
  snapshot: MemoryEvidenceSnapshot,
  historicalClaim: string | undefined,
): MemoryCompanionClaim[] | undefined {
  if (input === undefined) return [];
  if (!Array.isArray(input) || input.length > 8) return;
  const claims: MemoryCompanionClaim[] = [];
  for (const entry of input) {
    const claim = entry as Partial<MemoryCompanionClaim>;
    if (
      !claim ||
      typeof claim.claim !== 'string' ||
      claim.claim.trim().length < 3 ||
      claim.claim.length > 200 ||
      (historicalClaim !== undefined && !historicalClaim.includes(claim.claim)) ||
      !['supported', 'unsupported', 'unchecked'].includes(claim.verdict ?? '')
    )
      return;
    const evidenceInput = Array.isArray(claim.evidence) ? claim.evidence : [];
    if (evidenceInput.length > 2) return;
    const evidence: Array<{ path: string; quote: string }> = [];
    for (const e of evidenceInput) {
      if (
        !e ||
        typeof e.path !== 'string' ||
        typeof e.quote !== 'string' ||
        e.quote.trim().length < 12 ||
        e.quote.length > 400
      )
        return;
      const targetPath = normalizeEvidencePath(e.path);
      const matched = snapshot.files.find(
        (f) =>
          (f.path === e.path || normalizeEvidencePath(f.path) === targetPath) &&
          quoteMatchesText(f.text, e.quote),
      );
      if (!matched) return;
      evidence.push({ path: matched.path, quote: e.quote });
    }
    if (claim.verdict === 'supported' && evidence.length === 0) return;
    claims.push({ claim: claim.claim, verdict: claim.verdict!, evidence });
  }
  return claims;
}

/**
 * A blanket `supported` requires every claim slice covered and supported.
 * Uncovered sentences or any non-supported claim slice downgrade to
 * `partially-supported`; legacy single-slice claims keep the plain verdict.
 */
function enforceClaimCoverage(
  verdict: MemoryCompanionVerdict['verdict'],
  claims: MemoryCompanionClaim[],
  historicalClaim: string | undefined,
): MemoryCompanionVerdict['verdict'] {
  if (verdict !== 'supported') return verdict;
  // Legacy callers without claim context keep the plain verdict; coverage is
  // enforced only where the host supplies the historical claim text.
  if (!historicalClaim) return verdict;
  const slices = claimSlices(historicalClaim);
  const multi = slices.length > 1;
  if (multi && claims.length === 0) return 'partially-supported';
  const mixed = claims.some((c) => c.verdict !== 'supported');
  // A repeated word shared by several sentences is not coverage of any of
  // them. Every substantive character must belong to a cited claim slice.
  const covered = new Uint8Array(historicalClaim.length);
  // Each citation covers one occurrence, even if several sentences are identical.
  const nextOccurrence = new Map<string, number>();
  for (const c of claims) {
    const start = historicalClaim.indexOf(c.claim, nextOccurrence.get(c.claim) ?? 0);
    if (start < 0) continue;
    const end = start + c.claim.length;
    nextOccurrence.set(c.claim, end);
    covered.fill(1, start, end);
  }
  const uncovered =
    claims.length > 0 &&
    [...historicalClaim.matchAll(/[\p{L}\p{N}]/gu)].some((m) => !covered[m.index]);
  return mixed || uncovered ? 'partially-supported' : verdict;
}
