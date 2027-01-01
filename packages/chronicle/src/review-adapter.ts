import { createHash, randomUUID } from 'node:crypto';
import type { ChronicleContext } from './context.js';
import type { ChronicleEventSink } from './sink.js';
import type { ChronicleEventInput } from './types.js';

/**
 * The slice of the `chimera.review_complete` payload this adapter reads. The
 * full type (`ChimeraReviewCompletePayload`) lives with the review plugin,
 * above chronicle in the core layering, and is structurally assignable here.
 */
interface ReviewCompletePayloadView {
  reviewText?: string;
  status?: string;
  sessionId?: string | undefined;
  parsedReport?:
    | {
        findings?: ReadonlyArray<{
          id?: string;
          fingerprint: string;
          severity: string;
          title: string;
          location?: { file: string; line?: number | undefined } | undefined;
          verification?: { status?: string | undefined } | undefined;
        }>;
      }
    | undefined;
  usage?:
    | {
        inputTokens: number;
        outputTokens: number;
        cacheReadTokens?: number | undefined;
        cacheWriteTokens?: number | undefined;
        totalTokens: number;
        costUsd: number;
        iterations?: number | undefined;
        toolCalls?: number | undefined;
        durationMs?: number | undefined;
        attemptsUsed?: number | undefined;
      }
    | undefined;
  scopeManifest?:
    | {
        headSha?: string | undefined;
        isIncremental?: boolean | undefined;
        skippedFiles?: ReadonlyArray<{ path: string; reason: string }> | undefined;
      }
    | undefined;
  bundle?: {
    cwd?: string;
    headSha?: string | undefined;
    cascadeDepth?: number | undefined;
    fileProvenance?: ReadonlyArray<{ agentId?: string | undefined }>;
    kanbanCard?: { id?: string } | undefined;
    config?: { provider?: string | undefined; model?: string | undefined } | undefined;
    files?: ReadonlyArray<{ path: string; isIncrementalDelta?: boolean | undefined }>;
    skippedFiles?: ReadonlyArray<{ path: string; reason: string }> | undefined;
  };
}

export interface ChronicleReviewAdapterOptions {
  events: {
    onPattern(pattern: string, handler: (event: unknown, payload: unknown) => void): () => void;
  };
  journal: ChronicleEventSink;
  context: ChronicleContext | (() => ChronicleContext);
  onPersistError?: ((error: unknown, event: ChronicleEventInput) => void) | undefined;
}

/**
 * Bridges Chimera review completions into Chronicle as structured,
 * queryable events. Each finding (severity + file:line + title) becomes
 * one Chronicle event so queries like "which sessions had critical auth
 * findings" are a single WHERE clause instead of a cross-store join.
 *
 * Also persists one summary event per review with duration, model, and
 * severity-count aggregates so review-level analytics (frequency, model
 * usage, cascade depth) are self-contained in Chronicle.
 */
export function wireReviewFindingsToChronicle(options: ChronicleReviewAdapterOptions): () => void {
  const unsubscribe = options.events.onPattern(
    'chimera.review_complete',
    (_event: unknown, raw: unknown) => {
      const payload = raw as ReviewCompletePayloadView;
      if (!payload?.reviewText) return;
      if (payload.status !== 'success') return;

      const context = typeof options.context === 'function' ? options.context() : options.context;
      // Never fall back to `bundle.cwd`: an absolute path is not a session id
      // and must not enter the envelope. Without one, the context's session
      // (already in `context.scope`) stands.
      const sessionId = payload.sessionId;
      const agentId = payload.bundle?.fileProvenance?.find((e) => e.agentId)?.agentId;
      const taskId = payload.bundle?.kanbanCard?.id;
      const provider = payload.bundle?.config?.provider;
      const model = payload.bundle?.config?.model;
      const cascadeDepth = payload.bundle?.cascadeDepth ?? 0;
      const now = new Date().toISOString();

      // Prefer pre-parsed + disk-verified structured findings from the runtime
      // owner when present (dropping failed disk verifications); fall back to
      // minimal Markdown parsing for legacy callers.
      const findings: ParsedFinding[] = payload.parsedReport?.findings
        ? payload.parsedReport.findings
            .filter((f) => f.verification?.status !== 'failed')
            .map((f) => ({
              severity: f.severity.toLowerCase(),
              ...(f.location?.file ? { file: f.location.file } : {}),
              ...(f.location?.line !== undefined ? { line: f.location.line } : {}),
              title: f.title,
              fingerprint: f.fingerprint,
            }))
        : parseFindings(payload.reviewText);

      // One Chronicle event per finding
      for (const finding of findings) {
        const eventId = randomUUID();
        const input: ChronicleEventInput = {
          eventType: `finding.${finding.severity}` as const,
          occurredAt: now,
          scope: {
            ...context.scope,
            ...(sessionId ? { sessionId } : {}),
            ...(agentId ? { agentId } : {}),
            ...(taskId ? { taskId } : {}),
          },
          correlation: context.correlation,
          resource: finding.file
            ? {
                kind: 'file',
                id: `finding:${finding.fingerprint}`,
                path: finding.file,
                ...(finding.line !== undefined ? { lineStart: finding.line } : {}),
              }
            : undefined,
          outcome: 'success',
          attributes: {
            findingId: eventId,
            fingerprint: finding.fingerprint,
            severity: finding.severity,
            title: finding.title,
            file: finding.file,
            line: finding.line,
            source: 'chimera',
            model,
            provider,
            cascadeDepth,
          },
          tags: {
            collector: 'review-adapter',
            family: 'finding',
            severity: finding.severity,
          },
        };
        options.journal.append(input).catch((error) => options.onPersistError?.(error, input));
      }

      // Legacy callers without parsedReport or usage only emit a summary when
      // findings were parsed; structured/usage-instrumented runs emit the
      // summary even on all-clear so token & review frequency telemetry is preserved.
      if (findings.length === 0 && !payload.parsedReport && !payload.usage) return;

      const headSha = payload.scopeManifest?.headSha ?? payload.bundle?.headSha;
      const skippedFileCount =
        payload.scopeManifest?.skippedFiles?.length ?? payload.bundle?.skippedFiles?.length;
      const isIncremental =
        payload.scopeManifest?.isIncremental ??
        payload.bundle?.files?.some((f) => f.isIncrementalDelta === true);

      // Summary event per review
      const summaryInput: ChronicleEventInput = {
        eventType: 'review.completed',
        occurredAt: now,
        scope: {
          ...context.scope,
          ...(sessionId ? { sessionId } : {}),
          ...(agentId ? { agentId } : {}),
          ...(taskId ? { taskId } : {}),
        },
        correlation: context.correlation,
        outcome: 'success',
        attributes: {
          totalFindings: findings.length,
          severityCounts: aggregateSeverities(findings),
          files: payload.bundle?.files?.map((f) => f.path),
          ...(headSha ? { headSha } : {}),
          ...(skippedFileCount !== undefined ? { skippedFileCount } : {}),
          ...(isIncremental ? { isIncremental: true } : {}),
          ...(payload.usage ? { usage: payload.usage } : {}),
          model,
          provider,
          cascadeDepth,
          status: payload.status,
        },
        tags: {
          collector: 'review-adapter',
          family: 'review',
        },
      };
      options.journal
        .append(summaryInput)
        .catch((error) => options.onPersistError?.(error, summaryInput));
    },
  );

  return unsubscribe;
}

// ── Minimal finding parser ──────────────────────────────────────────

interface ParsedFinding {
  severity: string;
  file?: string | undefined;
  line?: number | undefined;
  title: string;
  fingerprint: string;
}

/** Match a severity heading: ### Critical (N) */
const SEVERITY_HEADING = /^###\s+(critical|high|medium|low)\b/i;

/** Match a numbered finding item: captures everything after "N. " */
const ITEM_CAPTURE = /^\d+\.\s+(.*)$/;

/** Match an optional [TAG] prefix at the start of content. */
const TAG_PREFIX = /^\[(\w+)\]\s*/;

/**
 * Extract file:line — description from finding content.
 * Mirrors canonical parseFindingSegment() in review-finding-parser.ts
 * but uses `\s+` instead of `\s*` before the separator to prevent
 * hyphens inside file paths (e.g. `my-file.ts`) from being consumed
 * as the description separator.
 */
const FILE_REF = /^(.+?)(?::(\d+))?\s+[—–]\s*(.+)$/;

/** Match a path-like reference as fallback when no file:line — pattern is found. */
const PATH_REF = /^([a-zA-Z_./\\][a-zA-Z0-9_./\\-]*\.\w+)(?::(\d+))?/;

/**
 * Un-wrap the first balanced backtick pair at the citation position so the
 * canonical `` `path/file.ts:42` `` citation format resolves to a real file
 * key. Mirrors the same step in parseFindingSegment()
 * (packages/core/src/plugins/review-finding-parser.ts); the adapter
 * deliberately does not import that parser, so the step has to be kept in
 * sync here. Without it the backticks land in `file`/`resource.path` and the
 * trailing `:line` is never parsed, so a "findings in file X" query cannot
 * match and the Chronicle resource id is pollute-able by any citation.
 *
 * Only the FIRST balanced pair is unwrapped and only when the inner content
 * starts with a path-like character and is followed by a separator or end of
 * string, so a backtick construct inside the description is preserved.
 */
function unwrapCitation(remaining: string): string {
  const citationMatch = remaining.match(
    /^(`+)([a-zA-Z_./\\:][^`]*[a-zA-Z0-9_./\\:])\1(?=\s*[—–-]|\s*$)/,
  );
  if (!citationMatch) return remaining;
  const inner = citationMatch[2]!;
  const afterCitation = remaining.slice(citationMatch[0].length);
  return `${inner}${afterCitation}`;
}

function parseFindings(reviewText: string): ParsedFinding[] {
  const findings: ParsedFinding[] = [];
  let currentSeverity: string | null = null;

  for (const rawLine of reviewText.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    const heading = line.match(SEVERITY_HEADING);
    if (heading) {
      currentSeverity = heading[1]!.toLowerCase();
      continue;
    }

    if (!currentSeverity) continue;

    // Step 1: capture everything after "N. " (mirrors canonical first step)
    const item = line.match(ITEM_CAPTURE);
    if (!item) continue;
    let remaining = item[1]!.trim();
    if (!remaining) continue;

    // Step 2: strip optional [TAG] prefix (mirrors canonical tag extraction)
    const tag = remaining.match(TAG_PREFIX);
    if (tag) remaining = remaining.slice(tag[0].length).trim();

    // Step 3: unwrap a backticked citation (mirrors canonical step)
    remaining = unwrapCitation(remaining);

    // Step 4: extract file:line — description (mirrors canonical FILE_REF)
    const refMatch = remaining.match(FILE_REF);
    let file: string | undefined;
    let lineNum: number | undefined;
    let desc: string;

    if (refMatch) {
      file = refMatch[1]!.trim();
      lineNum = refMatch[2] !== undefined ? Number.parseInt(refMatch[2]!, 10) : undefined;
      desc = refMatch[3]!.trim();
    } else {
      // Step 5: fallback — try PATH_REF when no — separator (mirrors canonical fallback)
      const pathFallback = remaining.match(PATH_REF);
      if (pathFallback) {
        file = pathFallback[1]!.trim();
        lineNum = pathFallback[2] !== undefined ? Number.parseInt(pathFallback[2]!, 10) : undefined;
        const afterFile = remaining.slice(pathFallback[0].length).trim();
        desc = afterFile.replace(/^[—–-]\s*/, '').trim() || remaining;
      } else {
        // No file reference at all — treat entire remaining as description
        desc = remaining;
      }
    }

    // Validate extracted file looks like a path; reset if not
    if (file && !file.includes('/') && !file.includes('\\') && !file.includes('.')) {
      file = undefined;
      desc = remaining;
    }

    const title = desc.split(/\.\s/)[0]!.trim() || desc;
    const fingerprint = computeFingerprint(file ?? '', lineNum ?? null, title);

    findings.push({
      severity: currentSeverity,
      file,
      line: lineNum,
      title,
      fingerprint,
    });
  }

  return findings;
}

function computeFingerprint(file: string, line: number | null, title: string): string {
  const normalizedFile = file.replace(/\\/g, '/').trim().toLowerCase();
  const lineStr = line != null && line >= 0 ? String(line) : '0';
  const normalizedTitle = title
    .trim()
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const hash = createHash('sha256');
  hash.update(`${normalizedFile}:${lineStr}:${normalizedTitle}`);
  return hash.digest('hex');
}

function aggregateSeverities(findings: ParsedFinding[]): Record<string, number> {
  const counts: Record<string, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
  };
  for (const f of findings) {
    const sev = f.severity;
    if (Object.hasOwn(counts, sev)) counts[sev]!++;
  }
  return counts;
}
