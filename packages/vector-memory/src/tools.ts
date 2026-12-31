/**
 * Vector memory tools — agent-facing surface for the vector store.
 *
 * The tools mirror sage's tool patterns:
 *  - reads (`vector_memory_search`, `vector_memory_stats`) → `permission: 'auto'`
 *  - writes (`vector_memory_remember`, `vector_memory_forget`) → `permission: 'confirm'`
 *
 * All tools accept the store directly so hosts can wire them however they
 * like — there's no implicit dependency on the sage runtime surface.
 */
import type { Tool } from '@wrongstack/contracts/types';

import { checkInjectionValidity, isModelVisibleSage, type SageSurface } from '@wrongstack/sage';

import type { VectorMemoryStore } from './store.js';

/**
 * Options for {@link createVectorMemoryTools}.
 */
export interface VectorMemoryToolOptions {
  /**
   * SAGE surface used to rehydrate SAGE-mirror entries (entries whose
   * `metadata.source === 'sage'` carries a `metadata.sageId`) through the
   * official model-visibility guard (`isModelVisibleSage`). A mirror row can
   * outlive a visibility downgrade (`contextPolicy: 'never'`, hygiene status
   * flips) until the stale-mirror sweep runs, so the raw model-facing tool
   * must re-check the source of truth before surfacing the text.
   *
   * When omitted, SAGE-mirror entries are WITHHELD from
   * `vector_memory_search` entirely — fail-closed. Entries without a SAGE
   * mirror marker (independent vector data) are never affected.
   */
  sage?: Pick<SageSurface, 'getSage'> | undefined;
}

export function createVectorMemoryTools(
  store: VectorMemoryStore,
  options: VectorMemoryToolOptions = {},
): Tool[] {
  return [
    vectorMemoryRememberTool(store),
    vectorMemorySearchTool(store, options.sage),
    vectorMemoryStatsTool(store),
    vectorMemoryForgetTool(store),
  ];
}

interface RememberInput {
  text: string;
  summary?: string;
  tags?: string[];
  scope?: 'project' | 'user' | 'session';
  kind?: 'note' | 'fact' | 'summary' | 'snippet' | 'link';
  metadata?: Record<string, unknown>;
}

function vectorMemoryRememberTool(
  store: VectorMemoryStore,
): Tool<RememberInput, { id: string; hasVector: boolean }> {
  return {
    name: 'vector_memory_remember',
    category: 'Memory',
    description:
      'Persist a piece of knowledge into the local vector memory store. The text is embedded with the active embedding provider (transformers.js when available, otherwise the sage hashing provider). Returns the new entry id and whether an embedding was stored.',
    usageHint:
      'Store text you want to find later by *meaning*, not just exact keywords. ' +
      'Embeddings happen locally — no project text leaves the machine.',
    selection: {
      doNotUseWhen:
        'storing structured SAGE or lexical project facts that should be managed through standard session memory.',
      useInstead: ['remember'],
    },
    permission: 'confirm',
    mutating: true,
    riskTier: 'standard',
    timeoutMs: 5_000,
    capabilities: ['memory.write'],
    icon: 'settings',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', minLength: 1, description: 'The text to embed and store.' },
        summary: { type: 'string', description: 'Optional short label.' },
        tags: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional tags for later filtering.',
        },
        scope: {
          type: 'string',
          enum: ['project', 'user', 'session'],
          description: 'Visibility scope. Defaults to `project`.',
        },
        kind: {
          type: 'string',
          enum: ['note', 'fact', 'summary', 'snippet', 'link'],
          description: 'Entry kind. Defaults to `note`.',
        },
        metadata: {
          type: 'object',
          additionalProperties: true,
          description: 'Free-form metadata persisted as JSON.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        hasVector: { type: 'boolean' },
      },
      required: ['id', 'hasVector'],
    },
    execute: async (input, _ctx, opts) => {
      opts?.signal?.throwIfAborted();
      const entry = await store.remember(input);
      return { id: entry.id, hasVector: entry.vector !== undefined };
    },
  };
}

interface SearchInput {
  query: string;
  limit?: number;
  threshold?: number;
  scope?: 'project' | 'user' | 'session';
  kind?: 'note' | 'fact' | 'summary' | 'snippet' | 'link';
}

interface SearchOutput {
  hits: Array<{
    id: string;
    score: number;
    text: string;
    summary?: string | undefined;
    tags: string[];
  }>;
}

function vectorMemorySearchTool(
  store: VectorMemoryStore,
  sage: Pick<SageSurface, 'getSage'> | undefined,
): Tool<SearchInput, SearchOutput> {
  return {
    name: 'vector_memory_search',
    category: 'Memory',
    description:
      'Semantic search over the vector memory store. Embeds the query with the active provider and returns the top-k entries ranked by cosine similarity. Fails when the embedding provider is unavailable — fall back to lexical search (sage `memory_search`) in that case.',
    usageHint:
      'Use when you want results ranked by meaning. Pairs well with sage `memory_search` for keyword precision.',
    selection: {
      doNotUseWhen:
        'looking up exact keywords, identifiers, or when the local embedding provider is unavailable.',
      useInstead: ['memory_search', 'search_memory'],
    },
    permission: 'auto',
    mutating: false,
    riskTier: 'safe',
    timeoutMs: 5_000,
    capabilities: ['memory.read'],
    icon: 'search',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, description: 'The natural-language query.' },
        limit: {
          type: 'number',
          minimum: 1,
          maximum: 100,
          description: 'Max results (default 10).',
        },
        threshold: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          description: 'Minimum cosine similarity. Results below the floor are dropped.',
        },
        scope: {
          type: 'string',
          enum: ['project', 'user', 'session'],
          description: 'Restrict to a scope.',
        },
        kind: {
          type: 'string',
          enum: ['note', 'fact', 'summary', 'snippet', 'link'],
          description: 'Restrict to a kind.',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        hits: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              score: { type: 'number' },
              text: { type: 'string' },
              summary: { type: 'string' },
              tags: { type: 'array', items: { type: 'string' } },
            },
            required: ['id', 'score', 'text', 'tags'],
          },
        },
      },
      required: ['hits'],
    },
    execute: async (input, ctx, opts) => {
      opts?.signal?.throwIfAborted();
      const targetLimit =
        typeof input.limit === 'number' && Number.isFinite(input.limit)
          ? Math.max(1, Math.min(100, Math.floor(input.limit)))
          : 10;
      const visible: SearchOutput['hits'] = [];
      let cursor: { score: number; id: string } | undefined;
      while (visible.length < targetLimit) {
        opts?.signal?.throwIfAborted();
        const hits = await store.search(input.query, {
          limit: targetLimit,
          threshold: input.threshold !== undefined ? input.threshold : undefined,
          scope: input.scope,
          kind: input.kind,
          cursor,
          // An embedding outage must fail the call, not look like "no matches".
          failOnEmbeddingError: true,
        });
        if (hits.length === 0) break;
        const pageVisible = await modelVisibleHits(
          hits,
          sage,
          ctx?.session?.id,
          ctx?.projectRoot,
          targetLimit - visible.length,
        );
        visible.push(...pageVisible);
        if (hits.length < targetLimit) break;
        const last = hits[hits.length - 1]!;
        cursor = { score: last.score, id: last.entry.id };
      }
      return { hits: visible };
    },
  };
}

/** A mirror supplies the match score, never the text or authority to disclose it. */
async function modelVisibleHits(
  hits: Awaited<ReturnType<VectorMemoryStore['search']>>,
  sage: Pick<SageSurface, 'getSage'> | undefined,
  sessionId?: string,
  projectRoot?: string,
  maxVisible?: number,
): Promise<SearchOutput['hits']> {
  const visible: SearchOutput['hits'] = [];
  for (const { entry, score } of hits) {
    if (maxVisible !== undefined && visible.length >= maxVisible) break;
    if (entry.metadata?.source !== 'sage') {
      visible.push({
        id: entry.id,
        score,
        text: entry.text,
        summary: entry.summary,
        tags: entry.tags,
      });
      continue;
    }
    const id = entry.metadata.sageId;
    if (!sage || typeof id !== 'string' || !id.trim()) continue;
    const current = await sage.getSage(id).catch(() => null);
    if (
      !current ||
      current.id !== id ||
      !isModelVisibleSage(current, { sessionId, includeAudienceScoped: false })
    )
      continue;
    if (current.validity?.checks?.length) {
      const review = (await checkInjectionValidity([current], projectRoot)).get(id);
      if (!review || review.checks.some((c) => c.status !== 'satisfied')) continue;
    }
    visible.push({
      id: entry.id,
      score,
      text: current.text,
      summary: current.summary,
      tags: current.tags,
    });
  }
  return visible;
}

interface StatsInput {
  /** Reserved for future per-scope stats; kept for schema symmetry. */
  _scope?: never;
}

function vectorMemoryStatsTool(
  store: VectorMemoryStore,
): Tool<StatsInput, ReturnType<VectorMemoryStore['stats']>> {
  return {
    name: 'vector_memory_stats',
    category: 'Memory',
    description: 'Return counts, providers, and dimensions for the local vector memory store.',
    usageHint: 'Cheap diagnostic — safe to call any time.',
    permission: 'auto',
    mutating: false,
    riskTier: 'safe',
    timeoutMs: 1_000,
    capabilities: ['memory.read'],
    icon: 'search',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
    },
    execute: async () => store.stats(),
  };
}

interface ForgetInput {
  id: string;
}

interface ForgetOutput {
  removed: boolean;
}

function vectorMemoryForgetTool(store: VectorMemoryStore): Tool<ForgetInput, ForgetOutput> {
  return {
    name: 'vector_memory_forget',
    category: 'Memory',
    description: 'Remove an entry (and its vector) from the vector memory store.',
    usageHint:
      'Hard delete — no soft-delete tombstone. Use `vector_memory_search` to find the id first if you only have text.',
    permission: 'confirm',
    mutating: true,
    riskTier: 'standard',
    timeoutMs: 1_000,
    capabilities: ['memory.write'],
    icon: 'settings',
    inputSchema: {
      type: 'object',
      properties: {
        id: {
          type: 'string',
          minLength: 1,
          description: 'Entry id returned by `vector_memory_remember`.',
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: {
        removed: { type: 'boolean' },
      },
      required: ['removed'],
    },
    execute: async (input, _ctx, opts) => {
      opts?.signal?.throwIfAborted();
      // An unknown id THROWS: `{ removed: false }` was recorded as a success.
      if (!(await store.forget(input.id))) {
        throw new Error(`vector_memory_forget: no entry with id "${input.id}".`);
      }
      return { removed: true };
    },
  };
}
