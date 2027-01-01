import type { Tool } from '@wrongstack/contracts/types';
import { toolDiscoveryMetadata } from '@wrongstack/contracts/types/tool';
import {
  isToolReachable,
  sessionToolGroupFor,
  sessionToolGroupStates,
  stageDeferredToolSchema,
} from '@wrongstack/core/agent';
import { formatToolSignature } from '@wrongstack/toolflow';
import { KANBAN_ACTIONS, kanbanActionSchema } from './kanban-action-schema.js';
import { KANBAN_INPUT_SCHEMA } from './kanban-tool-schema.js';

export interface ToolSearchInput {
  query?: string | undefined;
  tags?: string[] | undefined;
  permission?: 'auto' | 'confirm' | 'deny' | undefined;
  mutating?: boolean | undefined;
  limit?: number | undefined;
}

export interface ToolSearchOutput {
  tools: {
    name: string;
    description: string;
    /**
     * Exact schema required by tool_use for an on-demand invocation. Present
     * on the leading results only; see `schemaOmitted`.
     */
    inputSchema?: Tool['inputSchema'] | undefined;
    usageHint?: string | undefined;
    /** Runtime family, suitable for passing back through the `tags` filter. */
    category?: string | undefined;
    /** Fine-grained runtime capabilities, when the tool declares them. */
    capabilities?: readonly string[] | undefined;
    aliases?: readonly string[] | undefined;
    deprecated?: Tool['deprecated'];
    cost?: Tool['cost'];
    preconditions?: Tool['preconditions'];
    retrySafe?: Tool['retrySafe'];
    idempotent?: Tool['idempotent'];
    estimatedDurationMs?: Tool['estimatedDurationMs'];
    selection?: Tool['selection'];
    permission: string;
    mutating: boolean;
    /** True when the schema was left out; search the exact name to get it. */
    schemaOmitted?: true | undefined;
    /** Compact one-line TypeScript call signature for omitted-schema entries. */
    signature?: string | undefined;
    schemaRevision?: string | undefined;
  }[];
  total: number;
  truncated: boolean;
  /** Guidance: why nothing matched, or how to get an omitted schema. */
  hint?: string | undefined;
  /**
   * Near-name matches among MCP-provisioned tools, present only when a query
   * matched nothing: the name the model used (any separator style, typo'd, or
   * missing the `mcp__<server>__` prefix) was close to a registered tool.
   */
  mcpSuggestions?:
    | {
        name: string;
        server: string;
        tool: string;
        /** 0-1 similarity between the query and the qualified tool name. */
        similarity: number;
      }[]
    | undefined;
  /** Total count of tools in the registry (for "no results" hints). */
  _available?: number;
}

export const toolSearchTool: Tool<ToolSearchInput, ToolSearchOutput> = {
  name: 'tool_search',
  category: 'Meta',
  description:
    'Search available tools by name or description, including deferred tools. Look up the exact name to load its input schema, then invoke the tool with tool_use.',
  usageHint:
    'SELF-DISCOVERY TOOL:\n\n' +
    '- Use when you need to find the right tool for a job.\n' +
    '- `query` searches names and descriptions.\n' +
    '- You can filter by `tags` (category, capability, or name terms), `permission`, or `mutating`.\n' +
    '- Search includes the tools this session can reach through the catalog.\n' +
    '- Search the exact name for `inputSchema`. Quick attaches it to the next request. Other profiles may include schemas on the first three results.\n' +
    '- Once you find the right tool name, invoke it with `tool_use`.\n' +
    'Call this before concluding a capability is unavailable.',
  permission: 'auto',
  mutating: false,
  timeoutMs: 1_000,
  capabilities: ['tool.meta'],
  icon: 'meta',
  inputSchema: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        description: 'Search query for tool name or description',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Filter by tags (e.g. "filesystem", "network", "dev")',
      },
      permission: {
        type: 'string',
        enum: ['auto', 'confirm', 'deny'],
        description: 'Filter by required permission level',
      },
      mutating: {
        type: 'boolean',
        description: 'Filter by mutating flag (true=filters that modify, false=read-only)',
      },
      limit: {
        type: 'integer',
        description: 'Maximum results to return (default: 20)',
        minimum: 1,
        maximum: 100,
      },
    },
  },
  async execute(input, ctx) {
    const rawLimit =
      typeof input.limit === 'number' && Number.isFinite(input.limit) ? input.limit : 20;
    const limit = Math.max(1, Math.min(Math.floor(rawLimit), 100));
    const catalog = ctx.catalogTools ?? ctx.tools;
    const query = input.query?.toLowerCase() ?? '';
    const variant = ctx.meta?.['systemPromptVariant'];
    const session = ctx.activeRunSessionWriter ?? ctx.session;
    const version = session?.providerToolSchemaVersion ?? 0;
    const versionedScout = variant === 'scout' && version >= 2;
    const hasToolUse = ctx.tools.some((tool) => tool.name === 'tool_use');
    const gateways = hasToolUse && ctx.tools.some((tool) => tool.name === 'tool_search');
    const grouped = new Map(
      variant === 'quick'
        ? []
        : sessionToolGroupStates(ctx).map(({ group, enabled }) => [group, enabled] as const),
    );
    const directlyAvailable = (tool: Tool) => ctx.tools.some(({ name }) => name === tool.name);
    const candidates =
      grouped.size === 0
        ? catalog
        : catalog.filter((tool) => {
            const group = sessionToolGroupFor(tool);
            const enabled = group && grouped.get(group);
            return enabled === undefined || (enabled && (hasToolUse || directlyAvailable(tool)));
          });
    const tools =
      versionedScout && !hasToolUse
        ? candidates.filter((tool) => isToolReachable(ctx, tool.name, tool))
        : candidates;
    const compact = variant === 'quick' || (versionedScout && gateways);
    const kanbanDirect = ctx.tools.some((tool) => tool.name === 'kanban');
    const directBoard = kanbanDirect && version >= 6 && !hasToolUse;
    const deferredKanban =
      !directBoard &&
      (compact ||
        (!kanbanDirect && ((version >= 1 && gateways) || (grouped.has('kanban') && hasToolUse))));
    const groupedDeferred = (tool: Tool) => {
      const group = sessionToolGroupFor(tool);
      return group !== undefined && grouped.has(group) && !directlyAvailable(tool);
    };
    const compactResult = (tool: Tool) =>
      compact ||
      (directBoard && isBuiltinKanban(tool)) ||
      (deferredKanban && isBuiltinKanban(tool)) ||
      groupedDeferred(tool);
    const actionQuery =
      deferredKanban && query.trim().startsWith('kanban:')
        ? query.trim().slice('kanban:'.length).trim()
        : undefined;
    const scores = new Map<Tool, number>();

    const filtered = tools.filter((t: Tool) => {
      const builtinKanban = isBuiltinKanban(t);
      if (actionQuery !== undefined && !builtinKanban) return false;
      if (deferredKanban && builtinKanban && !isToolReachable(ctx, t.name, t)) return false;
      if (query) {
        const score = actionQuery === undefined ? queryScore(t, query) : 2_000;
        if (score === 0) return false;
        scores.set(t, score);
      }
      if (input.tags && input.tags.length > 0) {
        // Tool historically exposed only a broad `category`, even though the
        // input called this filter `tags`. Include category, declared
        // capabilities, and name segments so callers can make a useful
        // semantic selection without already knowing a tool's exact family.
        // Empty candidates are dropped: `category` is optional and a name can
        // split into empty segments (`mcp__server__tool`, trailing `_`/`-`),
        // and the match below is bidirectional — `tag.includes('')` is always
        // true, so a single empty candidate made the tool match EVERY tag
        // filter, defeating it entirely.
        const searchableTags = [
          t.category ?? '',
          ...(t.capabilities ?? []),
          ...t.name.split(/[_-]/),
        ]
          .map((value) => value.toLowerCase())
          .filter((value) => value.length > 0);
        const requestedTags = input.tags.map((tag) => tag.trim().toLowerCase()).filter(Boolean);
        if (
          requestedTags.length > 0 &&
          !requestedTags.some((tag) =>
            searchableTags.some((candidate) => candidate.includes(tag) || tag.includes(candidate)),
          )
        ) {
          return false;
        }
      }
      if (input.permission && t.permission !== input.permission) {
        return false;
      }
      if (typeof input.mutating === 'boolean' && t.mutating !== input.mutating) {
        return false;
      }
      return true;
    });

    // Best match first; ties keep registry order.
    if (query) filtered.sort((x, y) => (scores.get(y) ?? 0) - (scores.get(x) ?? 0));
    const best = filtered[0];
    const exact = best && compactResult(best) && scores.get(best) === 2_000 ? best : undefined;
    const exactKanban = exact && isBuiltinKanban(exact);
    const operation =
      exactKanban && actionQuery !== undefined ? kanbanActionSchema(actionQuery) : undefined;
    const showActions = exactKanban && !operation && actionQuery !== '*';
    const schemaRevision =
      exact && !showActions && !(directBoard && isBuiltinKanban(exact))
        ? stageDeferredToolSchema(
            ctx,
            exact,
            operation && actionQuery !== undefined
              ? { action: actionQuery, inputSchema: operation }
              : undefined,
          )
        : undefined;
    // Full schemas only for the leading matches: a 20-result answer carrying
    // every schema and usage hint cost ~29 KB of context, most of it for tools
    // the model never calls. The rest stay identifiable by name and a short
    // description; searching the exact name returns that tool's schema.
    const results: ToolSearchOutput['tools'] = filtered.slice(0, limit).map((t, index) =>
      !compactResult(t) && index < SCHEMA_RESULTS
        ? {
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
            ...(t.usageHint ? { usageHint: t.usageHint } : {}),
            ...(t.category ? { category: t.category } : {}),
            ...(t.capabilities?.length ? { capabilities: t.capabilities } : {}),
            ...toolDiscoveryMetadata(t),
            permission: t.permission,
            mutating: t.mutating,
          }
        : {
            name: t.name,
            description: shortDescription(t.description),
            ...(t.category ? { category: t.category } : {}),
            permission: t.permission,
            mutating: t.mutating,
            schemaOmitted: true as const,
            signature: formatToolSignature(t),
            ...(t === exact && schemaRevision ? { schemaRevision } : {}),
          },
    );

    // When no tools match, give the model actionable guidance so it
    // doesn't spiral through random queries. Tell it how many tools exist and
    // how to list them, so the next call narrows instead of guessing again.
    const totalAvailable = tools.length;
    // Tools the query found that `tags` / `permission` / `mutating` then
    // dropped. Saying "no tools matched" there sent models hunting for a tool
    // that was in the catalog all along (an `image_generate` search with
    // `permission: 'auto'` hid a confirm-gated tool).
    const excludedByFilters = results.length === 0 && query ? scores.size : 0;
    // Truly nothing matched: before telling the model to broaden the query,
    // check whether its name is close to an MCP-provisioned tool. Models
    // routinely search `github_search`-style names while registered tools are
    // qualified `mcp__github__search`, or mistype one segment — the ranked
    // scorer above scores all of those as zero hits.
    const mcpSuggestions = results.length === 0 && query ? nearestMcpTools(tools, query) : [];
    const hint = showActions
      ? `${actionQuery === undefined ? '' : 'Unknown Kanban action. '}Search "kanban:<action>" for one input schema, or "kanban:*" for the complete schema. Actions: ${KANBAN_ACTIONS.join(', ')}.`
      : excludedByFilters > 0
        ? `${excludedByFilters} tool(s) match "${input.query}" but the tags/permission/mutating filters excluded them; search again without those filters.`
        : mcpSuggestions.length > 0
          ? `Might the tool you're looking for be in this MCP? ${mcpSuggestions
              .map(
                (suggestion) =>
                  `${suggestion.name} (server "${suggestion.server}", ${Math.round(
                    suggestion.similarity * 100,
                  )}% name match)`,
              )
              .join(
                '; ',
              )}. Search the exact suggested name to get its schema, then call it with tool_use.`
          : results.length === 0 && query
            ? `No tools matched "${input.query}". ${totalAvailable} tools are available; try a broader query, or call tool_search with no query and limit up to 100.`
            : compact && !exact && results.length > 0
              ? 'Search an exact tool name to load its input schema for the next request.'
              : deferredKanban &&
                  !exactKanban &&
                  results.some((tool) => tool.name === 'kanban' && tool.schemaOmitted)
                ? 'Search "kanban" to list board operations, then "kanban:<action>" to load one input schema.'
                : !exact && filtered.slice(0, limit).some(groupedDeferred)
                  ? 'Search an exact tool name to load its input schema.'
                  : !compact && results.length > SCHEMA_RESULTS
                    ? `Schemas are included for the first ${SCHEMA_RESULTS} results; call tool_search with another tool's exact name to get its inputSchema.`
                    : undefined;

    return {
      tools: results,
      total: filtered.length,
      truncated: filtered.length > limit,
      ...(hint ? { hint } : {}),
      ...(mcpSuggestions.length > 0 ? { mcpSuggestions } : {}),
      _available: totalAvailable,
    };
  },
  serialize: (output, input) => renderToolSearch(output, input ?? {}),
};

function isBuiltinKanban(tool: Tool): boolean {
  return tool.name === 'kanban' && tool.inputSchema === KANBAN_INPUT_SCHEMA;
}

/** Words that carry no signal about which tool is meant. */
const QUERY_STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'the',
  'to',
  'of',
  'for',
  'with',
  'from',
  'into',
  'in',
  'on',
  'or',
  'by',
  'that',
  'this',
  'tool',
  'tools',
  'use',
  'using',
  'run',
  'make',
  'do',
  'get',
  'some',
  'my',
  'two',
  'want',
  'need',
]);

/** Results that carry their full input schema and usage hint. */
const SCHEMA_RESULTS = 3;

/** A usage hint beside a full schema; the exact-name search shows all of it. */
const USAGE_HINT_CHARS = 500;

/**
 * What the model reads. The generic object renderer clipped every result line
 * at 1,000 chars, so the "exact input schema" arrived cut mid-JSON and the
 * model guessed tool_use arguments. Leading schemas are sent whole here; usage
 * hints are bounded (the exact-name search returns one in full); the rest is
 * one line per tool.
 */
function renderToolSearch(output: ToolSearchOutput, input: ToolSearchInput): string {
  const requested = input.query?.trim().toLowerCase();
  const exactName =
    output.tools.length > 0 &&
    (requested === output.tools[0]?.name ||
      output.tools[0]?.aliases?.some((alias) => alias.toLowerCase() === requested));
  const header = [
    `tool_search: ${output.total} match(es)`,
    input.query ? ` for "${input.query}"` : '',
    output.truncated ? `, showing ${output.tools.length}` : '',
    typeof output._available === 'number' ? ` (${output._available} tools in catalog)` : '',
  ].join('');
  const lines = output.tools.map((tool, index) => {
    const flags = `${tool.permission}${tool.mutating ? ', mutating' : ''}`;
    if (tool.schemaRevision)
      return `${index + 1}. ${tool.name} [${flags}] — input schema revision ${tool.schemaRevision} attached for the next request.`;
    if (tool.schemaOmitted) return `${index + 1}. ${tool.name} [${flags}] — ${tool.description}`;
    // The exact-name lookup is the "give me everything" call: usage verbatim.
    // Beside a ranked list, one bounded line.
    const usage = exactName ? tool.usageHint?.trim() : tool.usageHint?.replace(/\s+/g, ' ').trim();
    const shownUsage =
      usage && !exactName && usage.length > USAGE_HINT_CHARS
        ? `${usage.slice(0, USAGE_HINT_CHARS - 1)}…`
        : usage;
    return [
      `${index + 1}. ${tool.name} [${flags}${tool.category ? `, ${tool.category}` : ''}]`,
      `   ${tool.description}`,
      ...(tool.aliases?.length ? [`   aliases: ${tool.aliases.join(', ')}`] : []),
      ...(tool.deprecated
        ? [`   deprecated since ${tool.deprecated.since}; use ${tool.deprecated.replacedBy}`]
        : []),
      ...(tool.cost ? [`   cost: ${tool.cost.kind}${tool.cost.fanOut ? ', fan-out' : ''}`] : []),
      ...(tool.preconditions?.length ? [`   preconditions: ${tool.preconditions.join('; ')}`] : []),
      ...(tool.retrySafe !== undefined ? [`   retrySafe: ${tool.retrySafe}`] : []),
      ...(tool.idempotent !== undefined ? [`   idempotent: ${tool.idempotent}`] : []),
      ...(tool.estimatedDurationMs !== undefined
        ? [`   estimatedDurationMs: ${tool.estimatedDurationMs}`]
        : []),
      ...(tool.selection
        ? [
            `   doNotUseWhen: ${tool.selection.doNotUseWhen}`,
            ...(tool.selection.useInstead?.length
              ? [`   useInstead: ${tool.selection.useInstead.join(', ')}`]
              : []),
          ]
        : []),
      `   inputSchema: ${JSON.stringify(tool.inputSchema ?? {})}`,
      ...(shownUsage ? [exactName ? `   usage:\n${shownUsage}` : `   usage: ${shownUsage}`] : []),
    ].join('\n');
  });
  const suggestionLines = (output.mcpSuggestions ?? []).map(
    (suggestion) =>
      `mcp suggestion: ${suggestion.name} [server "${suggestion.server}", tool "${suggestion.tool}", ${Math.round(suggestion.similarity * 100)}% name match]`,
  );
  return [
    header,
    ...lines,
    ...suggestionLines,
    ...(output.hint ? [`hint: ${output.hint}`] : []),
  ].join('\n');
}

/** First sentence of a description, capped — enough to tell tools apart. */
function shortDescription(description: string): string {
  const firstSentence = description.split(/(?<=\.)\s/)[0] ?? description;
  return firstSentence.length > 160 ? `${firstSentence.slice(0, 157)}...` : firstSentence;
}

/**
 * The words people use for a need, mapped to the words the tool catalog uses
 * for it. One-directional: a query term expands; tool text is never
 * rewritten. A model describing a task ("download", "website", "folder") does
 * not speak the catalog's vocabulary ("fetch", "browser", "directory").
 */
const QUERY_SYNONYMS: Readonly<Record<string, readonly string[]>> = {
  download: ['fetch', 'url'],
  http: ['fetch', 'url'],
  request: ['fetch'],
  api: ['fetch', 'url'],
  website: ['browser', 'page', 'url'],
  webpage: ['browser', 'page', 'url'],
  site: ['browser', 'page', 'url'],
  internet: ['web', 'search'],
  google: ['web', 'search'],
  screenshot: ['capture', 'png'],
  image: ['png', 'screenshot', 'vision'],
  picture: ['png', 'screenshot', 'image'],
  photo: ['png', 'screenshot', 'image'],
  folder: ['directory', 'tree'],
  list: ['tree', 'directory'],
  find: ['search', 'glob', 'grep'],
  name: ['path'],
  compare: ['diff'],
  difference: ['diff'],
  filename: ['glob', 'path'],
  text: ['grep', 'content'],
  task: ['todo', 'kanban'],
  checklist: ['todo'],
  script: ['exec', 'command'],
  command: ['exec', 'bash', 'shell'],
  shell: ['bash', 'pwsh', 'exec'],
  terminal: ['bash', 'pwsh', 'exec', 'shell'],
  powershell: ['pwsh'],
  commit: ['git'],
  branch: ['git'],
  history: ['git', 'log'],
  archive: ['zip', 'tar', 'compress'],
  zip: ['archive', 'compress'],
  subagent: ['delegate', 'spawn'],
  worker: ['delegate', 'subagent', 'spawn'],
  remember: ['memory'],
  recall: ['memory', 'remember'],
  dependency: ['install', 'package'],
  library: ['install', 'package'],
  vulnerability: ['audit', 'security'],
  cve: ['audit', 'security'],
};

/** Plural and verb forms reduced to the stem a tool's text most likely uses. */
function termForms(term: string): string[] {
  const forms = [term];
  if (term.length > 4 && term.endsWith('ies')) forms.push(`${term.slice(0, -3)}y`);
  else if (term.length > 4 && term.endsWith('es')) forms.push(term.slice(0, -2), term.slice(0, -1));
  else if (term.length > 3 && term.endsWith('s') && !term.endsWith('ss')) {
    forms.push(term.slice(0, -1));
  }
  if (term.length > 5 && term.endsWith('ing')) forms.push(term.slice(0, -3));
  if (term.length > 4 && term.endsWith('ed')) forms.push(term.slice(0, -2), term.slice(0, -1));
  return forms;
}

/** Every word that counts as a hit for one query term. */
function termAlternatives(term: string): string[] {
  const out = new Set<string>();
  for (const form of termForms(term)) {
    out.add(form);
    const synonyms = Object.hasOwn(QUERY_SYNONYMS, form) ? QUERY_SYNONYMS[form] : undefined;
    for (const synonym of synonyms ?? []) out.add(synonym);
  }
  return [...out].filter((alt) => alt.length > 1);
}

/**
 * A name reduced to its words, so either separator convention compares equal.
 *
 * The catalog mixes both (`codebase-search` in codebase-index/,
 * `architecture_decisions` at the root) and a caller types whichever style it
 * is used to. Compared literally, `codebase_search` was neither the name, nor
 * a name segment (`_` is not a segment separator), nor a substring of either —
 * the tool scored 0 and tool_search answered "No tools matched" for a tool
 * that exists, while the space-separated spelling of the same words matched.
 * Only the exact-name tier uses this; the word scoring below is unchanged.
 */
function nameKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * How well a tool answers a query. An exact tool name wins, then the whole
 * query found in the name or description. Otherwise the query is split into
 * words; each word counts through its plural/verb forms and catalog synonyms,
 * scored by where it lands (the whole name 6, a name segment 4, inside the name 2,
 * description/usage/category/capabilities 1). A tool must cover at least half
 * of the words: models describe what they need in phrases such as "generate
 * image with prompt and path", which as one literal substring matched nothing.
 */
function queryScore(t: Tool, query: string): number {
  const name = t.name.toLowerCase();
  const description = t.description.toLowerCase();
  const wanted = nameKey(query);
  if (wanted.length > 0) {
    if (nameKey(name) === wanted) return 2_000;
    if (t.aliases?.some((alias) => nameKey(alias) === wanted)) return 2_000;
  }
  if (name.includes(query) || description.includes(query)) return 1_000;
  const nameSegments = new Set(name.split(/[^a-z0-9]+/).filter(Boolean));
  const text = [
    description,
    ...(t.aliases ?? []).map((alias) => alias.toLowerCase()),
    (t.usageHint ?? '').toLowerCase(),
    (t.category ?? '').toLowerCase(),
    ...(t.capabilities ?? []).map((capability) => capability.toLowerCase()),
  ].join(' ');
  const terms = [
    ...new Set(
      query
        .split(/[^a-z0-9_-]+/)
        .map((w) => w.trim())
        .filter((w) => w.length > 1 && !QUERY_STOP_WORDS.has(w)),
    ),
  ];
  if (terms.length === 0) return 0;
  let hits = 0;
  let score = 0;
  for (const term of terms) {
    let best = 0;
    for (const alt of termAlternatives(term)) {
      if (alt === name) best = Math.max(best, 6);
      else if (nameSegments.has(alt)) best = Math.max(best, 4);
      else if (alt.length > 2 && name.includes(alt)) best = Math.max(best, 2);
      else if (text.includes(alt)) best = Math.max(best, 1);
    }
    if (best > 0) {
      hits++;
      score += best;
    }
  }
  return hits * 2 >= terms.length ? score : 0;
}

/**
 * "Tool not found" rescue: when the ranked scorer above matched nothing, the
 * name the model used may still be close to an MCP-provisioned tool. Models
 * search `github_search`-style names while registered tools are qualified as
 * `mcp__<server>__<tool>` (core/utils/tool-name.ts), and a typo in one
 * segment scores zero. Similarity is separator-agnostic token coverage or
 * edit distance over the qualified name with the `mcp__` prefix stripped —
 * the prefix is registration machinery, not something a model would type.
 */
const MCP_SUGGESTION_LIMIT = 3;
/** Below this 0-1 similarity a suggestion reads as noise, not help. */
const MCP_SUGGESTION_MIN_SIMILARITY = 0.6;
/** Skip the O(n*m) pass when even zero edits cannot reach the threshold. */
const MCP_SUGGESTION_LENGTH_SLACK = 0.4;

type McpSuggestion = NonNullable<ToolSearchOutput['mcpSuggestions']>;

function nearestMcpTools(tools: readonly Tool[], query: string): McpSuggestion {
  const suggestions: McpSuggestion = [];
  for (const tool of tools) {
    const parsed = parseMcpToolName(tool.name);
    if (!parsed) continue;
    const similarity = mcpNameSimilarity(query, `${parsed.server}__${parsed.tool}`);
    if (similarity >= MCP_SUGGESTION_MIN_SIMILARITY) {
      suggestions.push({ name: tool.name, server: parsed.server, tool: parsed.tool, similarity });
    }
  }
  suggestions.sort((a, b) => b.similarity - a.similarity);
  return suggestions.slice(0, MCP_SUGGESTION_LIMIT);
}

/** Split `mcp__<server>__<tool>`; the first `__` after the prefix separates. */
function parseMcpToolName(name: string): { server: string; tool: string } | undefined {
  if (!name.startsWith('mcp__')) return undefined;
  const rest = name.slice('mcp__'.length);
  const separator = rest.indexOf('__');
  if (separator <= 0 || separator >= rest.length - 2) return undefined;
  return { server: rest.slice(0, separator), tool: rest.slice(separator + 2) };
}

/** Lowercase word tokens; camelCase and every separator style split alike. */
function nameTokens(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Two-row Levenshtein; inputs are short tool names, so no early exit. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current: number[] = [i];
    for (let j = 1; j <= b.length; j++) {
      current.push(
        Math.min(
          (previous[j] ?? Number.MAX_SAFE_INTEGER) + 1,
          (current[j - 1] ?? Number.MAX_SAFE_INTEGER) + 1,
          (previous[j - 1] ?? Number.MAX_SAFE_INTEGER) + (a[i - 1] === b[j - 1] ? 0 : 1),
        ),
      );
    }
    previous = current;
  }
  return previous[b.length] ?? a.length;
}

/** Best 0-1 similarity: token coverage, or edit distance over packed words. */
function mcpNameSimilarity(query: string, qualifiedName: string): number {
  const queryTokens = nameTokens(query);
  const qualifiedTokens = nameTokens(qualifiedName);
  let covered = 0;
  for (const token of queryTokens) {
    if (qualifiedTokens.includes(token)) covered++;
  }
  const tokenScore = queryTokens.length > 0 ? covered / queryTokens.length : 0;
  const queryPacked = queryTokens.join('');
  const namePacked = qualifiedTokens.join('');
  let editScore = 0;
  if (
    queryPacked.length > 0 &&
    namePacked.length > 0 &&
    Math.abs(queryPacked.length - namePacked.length) <=
      MCP_SUGGESTION_LENGTH_SLACK * Math.max(queryPacked.length, namePacked.length)
  ) {
    editScore =
      1 - editDistance(queryPacked, namePacked) / Math.max(queryPacked.length, namePacked.length);
  }
  return Math.max(tokenScore, editScore);
}
