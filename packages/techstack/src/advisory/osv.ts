/**
 * TechStack — OSV (Open Source Vulnerabilities) advisory client.
 *
 * Uses the OSV /v1/querybatch endpoint to batch-query vulnerability
 * information for lists of PackageURLs. Chunks requests into batches
 * of at most 500 packages per the OSV API limits.
 *
 * @see https://osv.dev/docs/
 */

import { fixedThreshold } from '../policy/correction.js';
import { parseJsonResponse, requestWithRetry } from '../registry/http-fetch.js';
import type { Evidence } from '../types.js';
import { cvssBaseScore } from './cvss.js';

// ── Types ─────────────────────────────────────────────────────────────────

/** OSV query batch request shape */
interface OsvQueryBatchRequest {
  readonly queries: ReadonlyArray<{
    readonly package: {
      readonly purl: string;
    };
    readonly page_token?: string;
  }>;
}

/** OSV query batch response shape */
interface OsvQueryBatchResponse {
  readonly results: ReadonlyArray<{
    /** Set when this query has more advisories than the answer holds. */
    readonly next_page_token?: string;
    readonly vulns?: ReadonlyArray<{
      readonly id: string;
      readonly summary?: string;
      readonly details?: string;
      readonly aliases?: readonly string[];
      readonly severity?: ReadonlyArray<{
        readonly type: string;
        readonly score: string;
      }>;
      readonly database_specific?: {
        readonly severity?: string;
      };
      readonly affected?: ReadonlyArray<{
        readonly database_specific?: {
          readonly severity?: string;
        };
      }>;
    }>;
  }>;
}

/**
 * One OSV record as returned by /v1/querybatch (stub: id + modified) and
 * /v1/vulns/{id} (full: summary/details/severity vectors/database_specific).
 */
type OsvVulnRecord = NonNullable<OsvQueryBatchResponse['results'][number]['vulns']>[number];

/** Parsed advisory for a single package */
export interface OsvAdvisory {
  readonly fixed?: string | undefined;
  readonly id: string;
  readonly summary: string;
  readonly severity: 'info' | 'low' | 'medium' | 'high' | 'critical';
  readonly aliases: readonly string[];
}

/** Result of querying OSV for a batch of packages */
export interface OsvBatchResult {
  /** Map from PURL to advisories found for that package */
  readonly advisories: Map<string, readonly OsvAdvisory[]>;
  readonly evidence: Evidence;
}

// ── Constants ──────────────────────────────────────────────────────────────

const OSV_API_BASE = 'api.osv.dev';
const OSV_QUERY_BATCH_PATH = '/v1/querybatch';
export const MAX_BATCH_SIZE = 500;
/** Guard against a server that repeats its page token. */
const MAX_PAGES = 100;

// ── Severity mapping ───────────────────────────────────────────────────────

function mapSeverity(
  osvSeverity?: ReadonlyArray<{ readonly type: string; readonly score: string }>,
  databaseSeverity?: string,
): 'info' | 'low' | 'medium' | 'high' | 'critical' {
  // Check CVSS score first. OSV `score` is either a plain number or the full
  // CVSS vector string (`CVSS:3.1/...`); parseFloat on a vector yields NaN,
  // so vectors are computed to their base score (see cvss.ts).
  if (osvSeverity && osvSeverity.length > 0) {
    let highestScore = 0;
    for (const s of osvSeverity) {
      if (s.type === 'CVSS_V3' || s.type === 'CVSS_V2') {
        const direct = Number(s.score);
        const score =
          s.score.trim() !== '' && Number.isFinite(direct)
            ? direct
            : cvssBaseScore(s.type, s.score);
        if (score !== undefined && Number.isFinite(score)) {
          highestScore = Math.max(highestScore, score);
        }
      }
    }
    if (highestScore >= 9.0) return 'critical';
    if (highestScore >= 7.0) return 'high';
    if (highestScore >= 4.0) return 'medium';
    if (highestScore >= 0.1) return 'low';
  }

  // Check database_specific severity
  if (databaseSeverity) {
    const ds = databaseSeverity.toLowerCase();
    if (ds === 'critical') return 'critical';
    if (ds === 'high') return 'high';
    if (ds === 'medium' || ds === 'moderate') return 'medium';
    if (ds === 'low') return 'low';
  }

  return 'info';
}

const OSV_VULN_PATH_PREFIX = '/v1/vulns/';
/**
 * Cap on GET /v1/vulns/{id} hydration lookups per call (cache hits are free).
 * One old package can have dozens of advisories; at 25 the rest of the project
 * was rated 'info', critical ones included.
 */
const DEFAULT_MAX_VULN_LOOKUPS = 1000;
const VULN_LOOKUP_CONCURRENCY = 10;
const NOT_LOADED = 'Details could not be loaded; the severity is unknown';

/** Process-level hydration cache: one GET per vuln id per process. */
const vulnDetailCache = new Map<string, { detail: OsvVulnRecord; expires: number }>();

export interface OsvBatchOptions {
  readonly signal?: AbortSignal | undefined;
  /**
   * Cap on GET /v1/vulns/{id} lookups per call for severity/summary
   * hydration. Cache hits are free; 0 disables hydration and degrades every
   * advisory to the querybatch stub mapping (severity 'info').
   */
  readonly maxSeverityLookups?: number | undefined;
}

/**
 * Fetch the full OSV record for one vuln id (GET /v1/vulns/{id}).
 * Best-effort: non-cancellation failures (404, transport, malformed body)
 * resolve to undefined so the querybatch stub mapping still applies.
 */
async function fetchVulnDetail(
  id: string,
  signal?: AbortSignal,
): Promise<OsvVulnRecord | undefined> {
  try {
    const response = await requestWithRetry({
      hostname: OSV_API_BASE,
      path: `${OSV_VULN_PATH_PREFIX}${encodeURIComponent(id)}`,
      method: 'GET',
      headers: { 'User-Agent': 'WrongStack-TechStack/1.0' },
      signal,
      timeoutMs: 30_000,
      maxAttempts: 2,
    });
    signal?.throwIfAborted();
    if (response.statusCode !== 200) return undefined;
    return parseJsonResponse<OsvVulnRecord>(response, `api.osv.dev${OSV_VULN_PATH_PREFIX}${id}`);
  } catch (error) {
    if (signal?.aborted) signal.throwIfAborted();
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    return undefined;
  }
}

// ── Core function ──────────────────────────────────────────────────────────

/**
 * Query OSV for advisories matching a list of PackageURLs.
 *
 * Chunks requests into batches of at most 500 PURLs per the OSV API limits.
 * The querybatch endpoint returns ID+modified stubs only (captured live,
 * 2026-09-22), so each unique vuln id is hydrated via GET /v1/vulns/{id} —
 * bounded by `maxSeverityLookups` and cached in-process — to feed real
 * severities and summaries into the advisories. Hydration is best-effort:
 * budget exhaustion or failed lookups degrade to the stub mapping.
 *
 * Returns a map from each queried PURL to its list of advisories (empty array
 * means no advisories found).
 */
export async function queryOsvBatch(
  purls: readonly string[],
  options: OsvBatchOptions = {},
): Promise<OsvBatchResult> {
  options.signal?.throwIfAborted();
  const advisories = new Map<string, readonly OsvAdvisory[]>();
  const stubsByPurl = new Map<string, readonly OsvVulnRecord[]>();

  // Initialize empty arrays for all PURLs
  for (const purl of purls) {
    advisories.set(purl, []);
  }

  // Chunk PURLs into batches
  const batches: string[][] = [];
  for (let i = 0; i < purls.length; i += MAX_BATCH_SIZE) {
    batches.push(purls.slice(i, i + MAX_BATCH_SIZE));
  }

  // One round per page: only the queries that got a `next_page_token` are asked again.
  const rounds = batches.map((purlsOfBatch) => ({
    batch: purlsOfBatch.map((purl): { purl: string; token?: string } => ({ purl })),
    page: 1,
  }));
  for (const { batch, page } of rounds) {
    if (page > MAX_PAGES) throw new Error('Incomplete OSV batch response');
    const requestBody: OsvQueryBatchRequest = {
      queries: batch.map(({ purl, token }) => ({
        package: { purl },
        ...(token ? { page_token: token } : {}),
      })),
    };

    const jsonBody = JSON.stringify(requestBody);

    const response = await requestWithRetry({
      hostname: OSV_API_BASE,
      path: OSV_QUERY_BATCH_PATH,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(jsonBody).toString(),
        'User-Agent': 'WrongStack-TechStack/1.0',
      },
      body: jsonBody,
      signal: options.signal,
      timeoutMs: 30_000,
      maxAttempts: 3,
    });
    if (response.statusCode !== 200) {
      throw new Error(`OSV API returned ${response.statusCode}: ${response.body.slice(0, 160)}`);
    }
    const result = parseJsonResponse<OsvQueryBatchResponse>(response, 'api.osv.dev/v1/querybatch');
    if (
      !Array.isArray(result?.results) ||
      result.results.length !== batch.length ||
      result.results.some(
        (row) =>
          !row ||
          typeof row !== 'object' ||
          Array.isArray(row) ||
          ('vulns' in row &&
            (!Array.isArray(row.vulns) ||
              row.vulns.some(
                (v: unknown) =>
                  !v ||
                  typeof v !== 'object' ||
                  !('id' in v) ||
                  typeof v.id !== 'string' ||
                  !v.id.trim(),
              ))),
      )
    )
      throw new Error('Incomplete OSV batch response');
    const more: { purl: string; token?: string }[] = [];
    for (const [i, { purl }] of batch.entries()) {
      const row = result.results[i];
      if (row?.vulns?.length)
        stubsByPurl.set(purl, [...(stubsByPurl.get(purl) ?? []), ...row.vulns]);
      if (row?.next_page_token) more.push({ purl, token: row.next_page_token });
    }
    if (more.length) rounds.push({ batch: more, page: page + 1 });
  }

  // Hydrate each unique vuln id with its full record. /v1/querybatch returns
  // ID+modified stubs only (captured live, 2026-09-22): without hydration the
  // advisories carry no severity signal at all and every finding surfaces as
  // 'info'. Budget + cache bound the cost; hydration failures degrade to the
  // stub mapping without throwing.
  const budget = Math.max(0, options.maxSeverityLookups ?? DEFAULT_MAX_VULN_LOOKUPS);
  const detailsById = new Map<string, OsvVulnRecord>();
  const toLoad: string[] = [];
  for (const id of new Set([...stubsByPurl.values()].flat().map((vuln) => vuln.id))) {
    const cached = vulnDetailCache.get(id);
    if (cached && cached.expires > Date.now()) detailsById.set(id, cached.detail);
    else if (toLoad.length < budget) toLoad.push(id);
  }
  let next = 0;
  const loadNext = async (): Promise<void> => {
    for (let id = toLoad[next++]; id !== undefined; id = toLoad[next++]) {
      options.signal?.throwIfAborted();
      const detail = await fetchVulnDetail(id, options.signal);
      if (!detail) continue;
      if (vulnDetailCache.size >= 2048) {
        const oldest = vulnDetailCache.keys().next().value;
        if (oldest) vulnDetailCache.delete(oldest);
      }
      vulnDetailCache.set(id, { detail, expires: Date.now() + 600000 });
      detailsById.set(id, detail);
    }
  };
  await Promise.all(Array.from({ length: VULN_LOOKUP_CONCURRENCY }, loadNext));
  const unrated = new Set<string>();
  for (const [purl, vulns] of stubsByPurl) {
    advisories.set(
      purl,
      vulns.map((vuln) => {
        const record = detailsById.get(vuln.id) ?? vuln;
        const rated = record.severity ?? record.database_specific ?? record.affected;
        if (!detailsById.has(vuln.id) && !rated) unrated.add(vuln.id);
        return {
          id: vuln.id,
          fixed: fixedThreshold(purl, record.affected),
          summary:
            record.summary ??
            record.details ??
            vuln.summary ??
            vuln.details ??
            (budget > 0 && unrated.has(vuln.id) ? NOT_LOADED : 'No summary available'),
          severity: mapSeverity(
            record.severity ?? vuln.severity,
            record.database_specific?.severity ??
              record.affected?.[0]?.database_specific?.severity ??
              vuln.database_specific?.severity ??
              vuln.affected?.[0]?.database_specific?.severity,
          ),
          aliases: record.aliases ?? vuln.aliases ?? [],
        };
      }),
    );
  }

  const evidence: Evidence = {
    kind: 'osv',
    source: 'https://api.osv.dev/v1/querybatch',
    retrievedAt: new Date().toISOString(),
    detail:
      `Queried ${purls.length} packages in ${batches.length} batch(es)` +
      (budget > 0 && unrated.size > 0 ? `; severity unknown for ${unrated.size} advisories` : ''),
  };

  return { advisories, evidence };
}

/**
 * Query OSV for a single PURL.
 * Convenience wrapper around queryOsvBatch.
 */
export async function queryOsvSingle(
  purl: string,
  options: OsvBatchOptions = {},
): Promise<readonly OsvAdvisory[]> {
  const result = await queryOsvBatch([purl], options);
  return result.advisories.get(purl) ?? [];
}
