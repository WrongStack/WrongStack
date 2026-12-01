import { isVisibleForModelContext } from '@wrongstack/contracts/types';
import {
  memoryQueryRelevance,
  memorySemanticRelevance,
  memoryStructuralRelevance,
} from '../retrieval/relevance.js';
import { normalizeTextKey } from '../store-helpers.js';
import type { Sage } from '../types.js';
import { contextualInjectionScore, MIN_RELATION_STRENGTH } from './tool-call-memory-scoring.js';
import type { ExtractedTriggerContext } from './tool-call-memory-triggers.js';
import { isMutationTrigger } from './tool-call-memory-triggers.js';
import type { SageRetrieverLike } from './tool-call-memory-types.js';

// One retriever contract: `tool-call-memory-types.ts` owns it. A second,
// independently-edited copy used to live here.
export type { SageRetrieverLike } from './tool-call-memory-types.js';

export interface RetrievedMemory {
  memory: Sage;
  relationStrength: number;
  retrievalReasons: string[];
}

const MIN_ANCESTOR_ANCHOR_SEGMENTS = 2;
const ANCESTOR_DECAY_PER_SEGMENT = 0.11;
/**
 * A `directory`/`package` anchor that equals the target names a whole scope,
 * not the thing being touched: `grep path=packages/webui` matched every note
 * "about packages/webui" at 0.95 whatever the pattern was. Judged on replayed
 * sessions, these injections were 10% relevant (grep) and never actionable,
 * against 69% for file/symbol anchors. Kept below every relation floor, so a
 * scope note now needs the query itself (pattern, path terms) to relate.
 */
const SCOPE_ANCHOR_EXACT_STRENGTH = 0.8;

export function pathAnchorRelation(
  memory: Sage,
  relPath: string,
): { strength: number; reason: string } | undefined {
  if (!relPath || relPath === '.') return undefined;
  const targetDepth = relPath.split('/').filter(Boolean).length;
  let best: { strength: number; reason: string } | undefined;
  for (const anchor of memory.anchors) {
    // Every path-bearing anchor counts — `symbol` and `command` anchors pin a
    // narrower scope than a bare `file` anchor, so an exact path hit scores
    // higher (matches memoryQueryRelevance / trigger scoring). Accumulate the
    // strongest candidate instead of returning on the first match: anchor
    // order must not determine the score when both a file and a symbol anchor
    // target the same path.
    if (!anchor.path) continue;
    const anchorNorm = anchor.path.replace(/\\/g, '/').replace(/^\.\//, '');
    if (anchorNorm === relPath) {
      const exact =
        anchor.type === 'symbol' || anchor.type === 'command'
          ? 0.98
          : anchor.type === 'directory' || anchor.type === 'package'
            ? SCOPE_ANCHOR_EXACT_STRENGTH
            : 0.95;
      if (!best || exact > best.strength) {
        best = {
          strength: exact,
          reason: `anchor:exact-${anchor.type}:${anchorNorm}`,
        };
      }
      continue;
    }
    const isPrefix = relPath.startsWith(`${anchorNorm}/`);
    if (isPrefix) {
      const anchorSegments = anchorNorm.split('/').filter(Boolean);
      if (anchorSegments.length < MIN_ANCESTOR_ANCHOR_SEGMENTS) continue;
      const distance = targetDepth - anchorSegments.length;
      const decayed = Math.max(0.35, 0.95 - distance * ANCESTOR_DECAY_PER_SEGMENT);
      if (!best || decayed > best.strength) {
        best = {
          strength: decayed,
          reason: `anchor:ancestor:${anchorNorm}+${distance}`,
        };
      }
    }
  }
  return best;
}

const isScopeAnchor = (anchor: Sage['anchors'][number]) =>
  anchor.type === 'directory' || anchor.type === 'package';

/**
 * The query channel's twin of {@link SCOPE_ANCHOR_EXACT_STRENGTH}: a path
 * query naming a directory/package anchor (`query:exact-package`) scored 0.96
 * and let the same scope notes back in through the search channel. The scope
 * match is capped; whatever the memory's text and narrower anchors prove on
 * their own still counts.
 */
function scopeAwareQueryRelevance(item: Sage, query: string) {
  const lexical = memoryQueryRelevance(item, query);
  const exactScope = lexical.evidence.some(
    (reason) => reason === 'query:exact-directory' || reason === 'query:exact-package',
  );
  if (!exactScope) return lexical;
  const narrower = memoryQueryRelevance(
    { ...item, anchors: item.anchors.filter((anchor) => !isScopeAnchor(anchor)) },
    query,
  );
  return narrower.strength >= SCOPE_ANCHOR_EXACT_STRENGTH
    ? narrower
    : { strength: SCOPE_ANCHOR_EXACT_STRENGTH, evidence: lexical.evidence };
}

function relativeProjectPath(projectRoot?: string, targetPath?: string): string {
  if (!targetPath) return '';
  const normalized = targetPath.replace(/\\/g, '/');
  if (!projectRoot) return normalized;
  const root = projectRoot.replace(/\\/g, '/');
  if (normalized.startsWith(`${root}/`)) {
    return normalized.slice(root.length + 1);
  }
  return normalized;
}

export function dedupeRetrievedByText(memories: RetrievedMemory[]): RetrievedMemory[] {
  const seen = new Set<string>();
  return memories.filter(({ memory }) => {
    const key = normalizeTextKey(memory.text);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function selectDiverseMemories(
  memories: Sage[],
  limit: number,
  reasonsById: Map<string, string[]> = new Map(),
): {
  selected: Sage[];
  dropped: ReadonlyArray<{ memory: Sage; reason: string }>;
} {
  const dropped: { memory: Sage; reason: string }[] = [];
  if (limit <= 0) {
    for (const memory of memories) {
      dropped.push({ memory, reason: `diversity cap is 0 (limit=${limit})` });
    }
    return { selected: [], dropped };
  }
  const selected: Sage[] = [];
  const deferred: Sage[] = [];
  const byKind = new Map<Sage['kind'], number>();
  let queryOnly = 0;
  let graphOnly = 0;
  for (const memory of memories) {
    const reasons = reasonsById.get(memory.id) ?? [];
    const hasPath = reasons.some((reason) => reason.startsWith('anchor:'));
    const hasGraph = reasons.some((reason) => reason.startsWith('graph:'));
    const hasQuery = reasons.some((reason) => reason.startsWith('query:'));
    if (!hasPath && hasGraph && graphOnly >= 1) {
      dropped.push({
        memory,
        reason: `graph-only diversity cap (1) for kind=${memory.kind}`,
      });
      continue;
    }
    if (!hasPath && !hasGraph && hasQuery && queryOnly >= 2) {
      dropped.push({
        memory,
        reason: `query-only diversity cap (2) for kind=${memory.kind}`,
      });
      continue;
    }
    const count = byKind.get(memory.kind) ?? 0;
    if (count >= 3) {
      deferred.push(memory);
      continue;
    }
    selected.push(memory);
    if (!hasPath && hasGraph) graphOnly++;
    else if (!hasPath && hasQuery) queryOnly++;
    byKind.set(memory.kind, count + 1);
    if (selected.length >= limit) {
      for (let i = memories.indexOf(memory) + 1; i < memories.length; i++) {
        const rest = memories[i]!;
        dropped.push({
          memory: rest,
          reason: `limit=${limit} reached before kind-diversity`,
        });
      }
      for (const pending of deferred) {
        dropped.push({
          memory: pending,
          reason: `limit=${limit} reached before kind-diversity (deferred drain)`,
        });
      }
      return { selected, dropped };
    }
  }
  for (const memory of deferred) {
    if (selected.length >= limit) {
      dropped.push({
        memory,
        reason: `deferred list exhausted; limit=${limit}`,
      });
      continue;
    }
    const reasons = reasonsById.get(memory.id) ?? [];
    const hasPath = reasons.some((reason) => reason.startsWith('anchor:'));
    const hasGraph = reasons.some((reason) => reason.startsWith('graph:'));
    const hasQuery = reasons.some((reason) => reason.startsWith('query:'));
    if (!hasPath && hasGraph && graphOnly >= 1) {
      dropped.push({
        memory,
        reason: `graph-only diversity cap (1) for kind=${memory.kind}`,
      });
      continue;
    }
    if (!hasPath && !hasGraph && hasQuery && queryOnly >= 2) {
      dropped.push({
        memory,
        reason: `query-only diversity cap (2) for kind=${memory.kind}`,
      });
      continue;
    }
    selected.push(memory);
    if (!hasPath && hasGraph) graphOnly++;
    else if (!hasPath && hasQuery) queryOnly++;
  }
  return { selected, dropped };
}

export async function retrieveTriggeredMemories(
  memory: SageRetrieverLike,
  trigger: ExtractedTriggerContext,
  limit: number,
  projectRoot?: string | undefined,
  relationFloor?: number | undefined,
  sessionId?: string | undefined,
): Promise<RetrievedMemory[]> {
  const candidateLimit = Math.max(limit * 2, limit);
  const pending: Array<Promise<RetrievedMemory[]>> = trigger.paths.map((p) =>
    memory
      .retrieveForPath({
        path: p,
        limit: candidateLimit,
        includeAncestors: true,
        includeStatuses: isMutationTrigger(trigger.trigger) ? ['active', 'stale'] : ['active'],
        includeAudienceScoped: false,
        sessionId,
      })
      .then((matches) =>
        matches.flatMap((item) => {
          const relation = pathAnchorRelation(item, relativeProjectPath(projectRoot, p));
          if (!relation) return [];
          return [
            {
              memory: item,
              relationStrength: relation.strength,
              retrievalReasons: [relation.reason],
            },
          ];
        }),
      ),
  );
  if (trigger.queryText.trim()) {
    const searchOptions = {
      limit: Math.max(candidateLimit * 4, 64),
      // Preserve semantic-only candidates until the SAME relation and budget
      // gates as path/lexical hits can judge them. Ordinary search stays capped.
      vectorCandidateLimit: Math.min(candidateLimit, 12),
      includeAudienceScoped: false,
      // Deliberately NOT `requireAllTerms`. The query handed to this
      // channel is `enrichPathQuery`'s output — the full path plus its
      // basename, stem and parent directory (e.g.
      // `packages/sage/src/retrieval/format.ts format.ts format retrieval`)
      // — which FTS5 expands into six ANDed prefix terms. Requiring all of
      // them meant a memory only matched if its text literally quoted the
      // whole path, so the query channel returned nothing on almost every
      // tool call and path anchors were doing all the work alone.
      //
      // Precision does not come from the MATCH here; it comes from the
      // `relationFloor` gate downstream (0.85 by default), which admits
      // only an exact anchor value in the query, two or more anchor-term
      // matches, three or more tag matches, or five-plus text terms that
      // cover the question. Letting the any-term retry run widens recall
      // without moving that bar.
      sessionId,
    };
    // Score one search hit against BOTH channels and keep the stronger
    // evidence. `vectorScore` is null for a purely lexical hit, and
    // `memoryQueryRelevance` is 0 for a purely semantic one — taking the max
    // is what lets a single gate serve both without a second threshold.
    const scoreHit = (item: Sage, vectorScore: number | null): RetrievedMemory => {
      const lexical = scopeAwareQueryRelevance(item, trigger.queryText);
      const semantic = memorySemanticRelevance(vectorScore);
      const evidence = [...lexical.evidence, ...semantic.evidence];
      return {
        memory: item,
        relationStrength: Math.max(lexical.strength, semantic.strength),
        retrievalReasons: evidence.length > 0 ? evidence : ['query:insufficient-evidence'],
      };
    };
    pending.push(
      memory.searchSageWithBreakdown
        ? memory
            .searchSageWithBreakdown(trigger.queryText, searchOptions)
            .then((hits) => hits.map((hit) => scoreHit(hit.memory, hit.vectorScore)))
        : memory
            .searchSage(trigger.queryText, searchOptions)
            .then((matches) => matches.map((item) => scoreHit(item, null))),
    );
  }
  const byId = new Map<string, RetrievedMemory>();
  for (const matches of await Promise.all(pending)) {
    for (const item of matches) {
      const existing = byId.get(item.memory.id);
      if (!existing) {
        byId.set(item.memory.id, item);
      } else {
        byId.set(item.memory.id, {
          memory: item.relationStrength > existing.relationStrength ? item.memory : existing.memory,
          relationStrength: Math.max(item.relationStrength, existing.relationStrength),
          retrievalReasons: [...new Set([...existing.retrievalReasons, ...item.retrievalReasons])],
        });
      }
    }
  }

  const graphSeeds = [...byId.values()].filter(
    (item) =>
      item.relationStrength >= 0.9 &&
      item.retrievalReasons.some(
        (reason) => reason.startsWith('anchor:') || reason.startsWith('query:exact-'),
      ),
  );
  if (memory.findRelatedSage && graphSeeds.length > 0) {
    const related = await memory.findRelatedSage(
      graphSeeds.map((item) => item.memory.id),
      {
        limit: candidateLimit,
        maxDepth: 2,
        includeStatuses: isMutationTrigger(trigger.trigger) ? ['active', 'stale'] : ['active'],
        includeAudienceScoped: false,
        sessionId,
      },
    );
    for (const item of related) {
      const relevance = memoryStructuralRelevance(
        item,
        graphSeeds.map((seed) => seed.memory),
      );
      if (!byId.has(item.id) && relevance.strength >= (relationFloor ?? MIN_RELATION_STRENGTH)) {
        byId.set(item.id, {
          memory: item,
          relationStrength: relevance.strength,
          retrievalReasons: relevance.evidence,
        });
      }
    }
  }

  // Re-apply the trigger's status filter to the union. The store honors
  // `includeStatuses` now, but a still-running daemon from an older build
  // does not, and a read trigger must never inject a memory verification has
  // already marked stale.
  const allowedStatuses: ReadonlySet<Sage['status']> = new Set<Sage['status']>(
    isMutationTrigger(trigger.trigger) ? ['active', 'stale'] : ['active'],
  );
  // Common model-visibility guard (@wrongstack/contracts): re-checks the
  // trigger's status set (a still-running daemon from an older build does not
  // honor `includeStatuses`), the absolute `contextPolicy: 'never'` ban,
  // audience exclusion (`includeAudienceScoped: false` above), and session
  // ownership — so no channel gap can put a banned row into model context.
  return [...byId.values()]
    .filter(({ memory: item }) =>
      isVisibleForModelContext(item, {
        statuses: [...allowedStatuses],
        includeAudienceScoped: false,
        sessionId,
      }),
    )
    .filter(({ memory: item }) => item.kind !== 'memory_review')
    .sort(
      (a, b) =>
        contextualInjectionScore(b.memory, b.relationStrength) -
        contextualInjectionScore(a.memory, a.relationStrength),
    );
}
