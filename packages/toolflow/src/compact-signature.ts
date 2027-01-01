/**
 * Ultra-compact TypeScript signature renderer for WrongStack tools.
 *
 * Turns verbose JSON Schemas (~250-400 tokens each) into 1-line TypeScript
 * call signatures (~15-30 tokens each) for ToolFlow discovery, self-healing
 * error hints, and Code Mode prompt surfaces.
 *
 * @module toolflow/compact-signature
 */
import type { JSONSchema, Tool } from '@wrongstack/contracts/types';

export interface CompactSignatureOptions {
  /** Include a short one-line description comment. Default: false. */
  includeDescription?: boolean | undefined;
  /** Maximum schema nesting depth before collapsing to `unknown`. Default: 3. */
  maxDepth?: number | undefined;
  /** Maximum object properties rendered inline. Default: 12. */
  maxProperties?: number | undefined;
}

const DEFAULT_MAX_DEPTH = 3;
const DEFAULT_MAX_PROPERTIES = 12;
const MAX_ENUM_ITEMS = 8;
const MAX_DESCRIPTION_CHARS = 80;

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED_HELPERS = new Set(['call', 'data', 'json', 'names', 'describe', 'signatures']);
const RESERVED_FN_PROPS = new Set([
  'name',
  'length',
  'call',
  'apply',
  'bind',
  'prototype',
  'toString',
  'arguments',
  'caller',
]);

function toCamelCase(segment: string): string {
  return segment.replace(/[-_]+([A-Za-z0-9])/g, (_, ch: string) => ch.toUpperCase());
}

function splitNamespace(name: string): { namespace: string; method: string } | undefined {
  const sepIndex = name.search(/[-_]/);
  if (sepIndex <= 0 || sepIndex >= name.length - 1) return undefined;
  const namespace = name.slice(0, sepIndex);
  const rest = name.slice(sepIndex + 1);
  if (!IDENTIFIER_RE.test(namespace)) return undefined;
  const method = toCamelCase(rest);
  if (!IDENTIFIER_RE.test(method)) return undefined;
  return { namespace, method };
}

function formatPropertyKey(key: string): string {
  return IDENTIFIER_RE.test(key) ? key : JSON.stringify(key);
}

function formatLiteral(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
    return String(value);
  }
  try {
    return JSON.stringify(value) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Render a JSONSchema node into a compact inline TypeScript type expression.
 */
export function schemaToCompactType(
  schema: JSONSchema | undefined,
  depth = 0,
  maxDepth = DEFAULT_MAX_DEPTH,
  maxProperties = DEFAULT_MAX_PROPERTIES,
): string {
  const safeMaxDepth = Number.isFinite(maxDepth)
    ? Math.max(0, Math.floor(maxDepth))
    : DEFAULT_MAX_DEPTH;
  const safeMaxProperties = Number.isFinite(maxProperties)
    ? Math.max(0, Math.floor(maxProperties))
    : DEFAULT_MAX_PROPERTIES;
  if (!schema || typeof schema !== 'object') return 'unknown';
  if (!Number.isFinite(depth) || depth >= safeMaxDepth) {
    if (schema.type === 'array') return 'unknown[]';
    if (schema.type === 'object') return 'Record<string, unknown>';
    return typeof schema.type === 'string' ? mapPrimitive(schema.type) : 'unknown';
  }

  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    const shown = schema.enum.slice(0, MAX_ENUM_ITEMS).map(formatLiteral);
    if (schema.enum.length > MAX_ENUM_ITEMS) shown.push('...');
    return shown.join(' | ');
  }

  const union = schema.oneOf ?? schema.anyOf;
  if (Array.isArray(union) && union.length > 0) {
    const parts = union.map((branch) =>
      schemaToCompactType(branch, depth + 1, maxDepth, maxProperties),
    );
    return [...new Set(parts)].join(' | ');
  }

  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const parts = schema.allOf.map((branch) =>
      schemaToCompactType(branch, depth + 1, maxDepth, maxProperties),
    );
    return [...new Set(parts)].join(' & ');
  }

  if (schema.type === 'array' || schema.items !== undefined) {
    const itemType = schemaToCompactType(schema.items, depth + 1, maxDepth, maxProperties);
    const wrapped =
      itemType.includes(' | ') || itemType.includes(' & ') ? `(${itemType})` : itemType;
    return `${wrapped}[]`;
  }

  if (schema.type === 'object' || schema.properties !== undefined) {
    const entries = Object.entries(schema.properties ?? {});
    if (entries.length === 0) {
      if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        const valType = schemaToCompactType(
          schema.additionalProperties,
          depth + 1,
          maxDepth,
          maxProperties,
        );
        return `Record<string, ${valType}>`;
      }
      return 'Record<string, unknown>';
    }
    const requiredSet = new Set(Array.isArray(schema.required) ? schema.required : []);
    // Put required properties first so they are never truncated.
    const sorted = [...entries].sort(([a], [b]) => {
      const aReq = requiredSet.has(a) ? 0 : 1;
      const bReq = requiredSet.has(b) ? 0 : 1;
      return aReq - bReq;
    });
    const requiredCount = entries.filter(([key]) => requiredSet.has(key)).length;
    const propertyLimit = Math.max(safeMaxProperties, requiredCount);
    const shown = sorted.slice(0, propertyLimit).map(([key, propSchema]) => {
      const opt = requiredSet.has(key) ? '' : '?';
      const propType = schemaToCompactType(propSchema, depth + 1, safeMaxDepth, safeMaxProperties);
      return `${formatPropertyKey(key)}${opt}: ${propType}`;
    });
    const omitted = sorted.length - shown.length;
    if (omitted > 0) shown.push(`/* +${omitted} more */`);
    return `{ ${shown.join('; ')} }`;
  }

  if (typeof schema.type === 'string') {
    return mapPrimitive(schema.type);
  }

  return 'unknown';
}

function mapPrimitive(type: string): string {
  switch (type) {
    case 'integer':
    case 'number':
      return 'number';
    case 'string':
      return 'string';
    case 'boolean':
      return 'boolean';
    case 'null':
      return 'null';
    case 'array':
      return 'unknown[]';
    case 'object':
      return 'Record<string, unknown>';
    default:
      return 'unknown';
  }
}

// The text goes to the model: never end on the high half of a surrogate pair.
const clip = (text: string, max: number): string =>
  text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

function truncateDescription(text: string | undefined): string {
  if (!text) return '';
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= MAX_DESCRIPTION_CHARS) return singleLine;
  return `${clip(singleLine, MAX_DESCRIPTION_CHARS - 1).trimEnd()}…`;
}

export interface ToolFlowToolOptions {
  /** Override the tool description when rendered in ToolFlow (`api()`, declarations, priming). */
  description?: string | undefined;
  /** Optional compact inputSchema tailored for `tool_script` callers. */
  inputSchema?: Tool['inputSchema'] | undefined;
  /** One-line JavaScript usage example surfaced by `api("tool_name")`. */
  example?: string | undefined;
  /** Exclude this tool from ToolFlow discovery (`api()`, namespace index, task-priming). */
  hidden?: boolean | undefined;
}

type ToolWithFlowOptions = Pick<
  Tool,
  'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'
> & {
  toolflow?: ToolFlowToolOptions | undefined;
  codemode?: ToolFlowToolOptions | undefined;
};

function resolveToolFlowOptions(tool: {
  toolflow?: ToolFlowToolOptions | undefined;
  codemode?: ToolFlowToolOptions | undefined;
}): ToolFlowToolOptions | undefined {
  return tool.toolflow ?? tool.codemode;
}

function visibleToolFlowTools<
  T extends {
    toolflow?: ToolFlowToolOptions | undefined;
    codemode?: ToolFlowToolOptions | undefined;
  },
>(tools: readonly T[]): T[] {
  return tools.filter((tool) => resolveToolFlowOptions(tool)?.hidden !== true);
}

/**
 * Format a single tool into a compact TypeScript call signature.
 *
 * Example:
 * `read(input: { path: string; offset?: number; limit?: number }): Promise<string> // data: { raw_text?: string; truncated?: boolean }`
 */
export function formatToolSignature(
  tool: ToolWithFlowOptions,
  opts: CompactSignatureOptions = {},
): string {
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxProperties = opts.maxProperties ?? DEFAULT_MAX_PROPERTIES;
  const flowOpts = resolveToolFlowOptions(tool);
  const effectiveSchema = flowOpts?.inputSchema ?? tool.inputSchema;
  const hasProps =
    effectiveSchema?.properties !== null &&
    effectiveSchema?.properties !== undefined &&
    typeof effectiveSchema.properties === 'object' &&
    Object.keys(effectiveSchema.properties).length > 0;
  const hasRequired =
    Array.isArray(effectiveSchema?.required) && effectiveSchema.required.length > 0;
  const inputType = schemaToCompactType(effectiveSchema, 0, maxDepth, maxProperties);
  const param = hasProps
    ? `input${hasRequired ? '' : '?'}: ${inputType}`
    : 'input?: Record<string, unknown>';

  const tags: string[] = [];
  if (tool.outputSchema) {
    const dataType = schemaToCompactType(tool.outputSchema, 0, Math.min(2, maxDepth), 8);
    tags.push(`data: ${dataType}`);
  }
  if (tool.mutating) {
    tags.push('mutating');
  }
  if (opts.includeDescription) {
    const desc = truncateDescription(flowOpts?.description ?? tool.description);
    if (desc) tags.push(desc);
  }
  const suffix = tags.length > 0 ? ` // ${tags.join(' | ')}` : '';
  return `${tool.name}(${param}): Promise<string>${suffix}`;
}

/**
 * Format a catalog of tools into a compact multi-line signature block.
 */
export function formatToolCatalogSignatures(
  tools: readonly ToolWithFlowOptions[],
  opts: CompactSignatureOptions = {},
): string {
  return visibleToolFlowTools(tools)
    .map((tool) => formatToolSignature(tool, opts))
    .join('\n');
}

function formatParam(
  tool: Pick<Tool, 'inputSchema'> & {
    toolflow?: ToolFlowToolOptions | undefined;
    codemode?: ToolFlowToolOptions | undefined;
  },
  maxDepth: number,
  maxProperties: number,
): string {
  const effectiveSchema = resolveToolFlowOptions(tool)?.inputSchema ?? tool.inputSchema;
  const hasProps =
    effectiveSchema?.properties !== null &&
    effectiveSchema?.properties !== undefined &&
    typeof effectiveSchema.properties === 'object' &&
    Object.keys(effectiveSchema.properties).length > 0;
  const hasRequired =
    Array.isArray(effectiveSchema?.required) && effectiveSchema.required.length > 0;
  const inputType = schemaToCompactType(effectiveSchema, 0, maxDepth, maxProperties);
  return hasProps
    ? `input${hasRequired ? '' : '?'}: ${inputType}`
    : 'input?: Record<string, unknown>';
}

/**
 * Render a grouped TypeScript ambient declaration (`declare const tools: { ... }`)
 * matching the runtime ToolFlow VM surface, including collision-safe namespaces
 * and typed `tools.data` shortcuts for tools declaring `outputSchema`.
 */
export function formatToolFlowDeclarations(
  tools: readonly ToolWithFlowOptions[],
  opts: CompactSignatureOptions = {},
): string {
  const visible = visibleToolFlowTools(tools);
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxProperties = opts.maxProperties ?? DEFAULT_MAX_PROPERTIES;
  const allNames = new Set(visible.map((t) => t.name));
  const occupiedTop = new Set<string>([...RESERVED_HELPERS, ...allNames]);

  const topLines: string[] = [
    '  call(name: string, input?: Record<string, unknown>): Promise<string>;',
    '  json(name: string, input?: Record<string, unknown>): Promise<unknown>;',
    '  names(): string[];',
    '  signatures(filter?: string | string[]): string;',
    '  describe(name: string): unknown;',
  ];

  const namespaces = new Map<string, Array<{ method: string; tool: (typeof visible)[number] }>>();
  for (const tool of visible) {
    const parsed = splitNamespace(tool.name);
    if (parsed && !occupiedTop.has(parsed.namespace)) {
      let bucket = namespaces.get(parsed.namespace);
      if (!bucket) {
        bucket = [];
        namespaces.set(parsed.namespace, bucket);
      }
      if (!bucket.some((entry) => entry.method === parsed.method)) {
        bucket.push({ method: parsed.method, tool });
      }
      continue;
    }
    if (RESERVED_HELPERS.has(tool.name) || !IDENTIFIER_RE.test(tool.name)) continue;
    topLines.push(
      `  ${tool.name}(${formatParam(tool, maxDepth, maxProperties)}): Promise<string>;`,
    );
  }

  for (const [ns, entries] of namespaces) {
    topLines.push(`  ${ns}: {`);
    for (const { method, tool } of entries) {
      topLines.push(
        `    ${method}(${formatParam(tool, maxDepth, maxProperties)}): Promise<string>;`,
      );
    }
    topLines.push('  };');
  }

  // Typed `tools.data` surface for tools declaring `outputSchema`.
  const structured = visible.filter((t) => t.outputSchema !== undefined);
  if (structured.length > 0) {
    const structuredNames = new Set(structured.map((t) => t.name));
    const occupiedData = new Set<string>([...RESERVED_FN_PROPS, ...structuredNames]);
    const dataNamespaces = new Map<
      string,
      Array<{ method: string; tool: (typeof structured)[number] }>
    >();
    const dataLines: string[] = [
      '    (name: string, input?: Record<string, unknown>): Promise<unknown>;',
    ];
    for (const tool of structured) {
      const returnType = schemaToCompactType(tool.outputSchema, 0, Math.min(2, maxDepth), 8);
      const parsed = splitNamespace(tool.name);
      if (parsed && !occupiedData.has(parsed.namespace)) {
        let bucket = dataNamespaces.get(parsed.namespace);
        if (!bucket) {
          bucket = [];
          dataNamespaces.set(parsed.namespace, bucket);
        }
        if (!bucket.some((entry) => entry.method === parsed.method)) {
          bucket.push({ method: parsed.method, tool });
        }
        continue;
      }
      if (RESERVED_FN_PROPS.has(tool.name) || !IDENTIFIER_RE.test(tool.name)) continue;
      dataLines.push(
        `    ${tool.name}(${formatParam(tool, maxDepth, maxProperties)}): Promise<${returnType}>;`,
      );
    }
    for (const [ns, entries] of dataNamespaces) {
      dataLines.push(`    ${ns}: {`);
      for (const { method, tool } of entries) {
        const returnType = schemaToCompactType(tool.outputSchema, 0, Math.min(2, maxDepth), 8);
        dataLines.push(
          `      ${method}(${formatParam(tool, maxDepth, maxProperties)}): Promise<${returnType}>;`,
        );
      }
      dataLines.push('    };');
    }
    topLines.push('  data: {', ...dataLines, '  };');
  } else {
    topLines.push('  data(name: string, input?: Record<string, unknown>): Promise<unknown>;');
  }

  const declarations = ['declare const tools: {', ...topLines, '};'];

  const byName = new Map(visible.map((t) => [t.name, t]));
  const jevTool = byName.get('jev');
  const llmTool = byName.get('llm');
  const councilTool = byName.get('council');
  if (jevTool || llmTool || councilTool) {
    const modelLines: string[] = [
      '  available(): { classify: boolean; complete: boolean; council: boolean; tools: string[] };',
    ];
    if (jevTool) {
      modelLines.push(
        `  classify(${formatParam(jevTool, maxDepth, maxProperties)}): Promise<unknown>;`,
      );
    }
    if (llmTool) {
      const llmSchema = resolveToolFlowOptions(llmTool)?.inputSchema ?? llmTool.inputSchema;
      const llmInputType = schemaToCompactType(llmSchema, 0, maxDepth, maxProperties);
      modelLines.push(`  complete(input: string | ${llmInputType}): Promise<unknown>;`);
    }
    if (councilTool) {
      const councilSchema =
        resolveToolFlowOptions(councilTool)?.inputSchema ?? councilTool.inputSchema;
      const councilInputType = schemaToCompactType(councilSchema, 0, maxDepth, maxProperties);
      modelLines.push(`  council(input: string | ${councilInputType}): Promise<unknown>;`);
    }
    declarations.push('declare const models: {', ...modelLines, '};');
  }

  declarations.push(
    'declare function api(query?: string | string[]): string;',
    'declare function mapConcurrent<T, R>(items: Iterable<T>, concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>;',
  );
  return declarations.join('\n');
}

type ToolSummaryEntry = Pick<
  Tool,
  'name' | 'aliases' | 'inputSchema' | 'outputSchema' | 'description' | 'usageHint' | 'mutating'
> & {
  toolflow?: ToolFlowToolOptions | undefined;
  codemode?: ToolFlowToolOptions | undefined;
};

/**
 * Render an ultra-compact namespace index (~98% smaller than raw JSON Schema)
 * listing available namespaces and top-level tools, pointing the model to
 * `api("namespace")` or `api("query")` for exact signatures on demand.
 */
export function formatToolFlowNamespaceSummary(tools: readonly ToolSummaryEntry[]): string {
  const visible = visibleToolFlowTools(tools);
  const allNames = new Set(visible.map((t) => t.name));
  const occupiedTop = new Set<string>([...RESERVED_HELPERS, ...allNames]);
  const namespaces = new Map<string, string[]>();
  const topLevel: string[] = [];

  for (const tool of visible) {
    const parsed = splitNamespace(tool.name);
    if (parsed && !occupiedTop.has(parsed.namespace)) {
      let bucket = namespaces.get(parsed.namespace);
      if (!bucket) {
        bucket = [];
        namespaces.set(parsed.namespace, bucket);
      }
      if (!bucket.includes(parsed.method)) {
        bucket.push(parsed.method);
      }
    } else {
      topLevel.push(tool.name);
    }
  }

  const lines: string[] = [
    `ToolFlow API (${visible.length} tools). Call api("namespace") or api("query") for exact signatures:`,
  ];
  if (topLevel.length > 0) {
    lines.push(`- core (${topLevel.length}): ${topLevel.sort().join(', ')}`);
  }
  const sortedNs = [...namespaces.entries()].sort(([a], [b]) => a.localeCompare(b));
  for (const [ns, methods] of sortedNs) {
    lines.push(`- ${ns} (${methods.length}): ${methods.sort().join(', ')}`);
  }
  const hasModels = ['jev', 'llm', 'council'].filter((m) => allNames.has(m));
  if (hasModels.length > 0) {
    lines.push(
      `- models (${hasModels.length}): available, ${hasModels.map((m) => (m === 'jev' ? 'classify' : m === 'llm' ? 'complete' : 'council')).join(', ')}`,
    );
  }
  return lines.join('\n');
}

/**
 * Synchronous in-VM tool discovery backing `api(query?)`.
 *
 * - No query / empty string → ultra-compact namespace index.
 * - Exact namespace name (e.g. `"codebase"`, `"git"`, `"models"`) → compact
 *   TypeScript signatures + descriptions for every tool in that namespace.
 * - Exact tool name / alias → signature + description + usage hint.
 * - Keyword string or `string[]` list → matching signatures + descriptions.
 */
export function queryToolFlowApi(
  tools: readonly ToolSummaryEntry[],
  query?: string | readonly string[] | undefined,
  opts: CompactSignatureOptions = {},
): string {
  const visible = visibleToolFlowTools(tools);
  const sigOpts: CompactSignatureOptions = { includeDescription: true, ...opts };
  if (query === undefined || (typeof query === 'string' && query.trim() === '')) {
    return formatToolFlowNamespaceSummary(visible);
  }

  const allNames = new Set(visible.map((t) => t.name));
  const occupiedTop = new Set<string>([...RESERVED_HELPERS, ...allNames]);

  const matchOne = (raw: string): ToolSummaryEntry[] => {
    const q = raw.trim().toLowerCase();
    if (!q) return [];
    if (q === 'models') {
      return visible.filter((t) => t.name === 'jev' || t.name === 'llm' || t.name === 'council');
    }
    const exact = visible.find(
      (t) =>
        t.name.toLowerCase() === q ||
        (t.aliases?.some((alias) => alias.toLowerCase() === q) ?? false),
    );
    if (exact) return [exact];

    const nsMatches = visible.filter((t) => {
      const parsed = splitNamespace(t.name);
      return Boolean(
        parsed && !occupiedTop.has(parsed.namespace) && parsed.namespace.toLowerCase() === q,
      );
    });
    if (nsMatches.length > 0) return nsMatches;

    return visible.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        (t.aliases?.some((alias) => alias.toLowerCase().includes(q)) ?? false) ||
        (resolveToolFlowOptions(t)?.description?.toLowerCase().includes(q) ?? false) ||
        (t.description?.toLowerCase().includes(q) ?? false),
    );
  };

  const queries: string[] =
    typeof query === 'string' ? [query] : query.filter((v): v is string => typeof v === 'string');
  const seen = new Set<string>();
  const matched: ToolSummaryEntry[] = [];
  for (const q of queries) {
    for (const tool of matchOne(q)) {
      if (!seen.has(tool.name)) {
        seen.add(tool.name);
        matched.push(tool);
      }
    }
  }

  if (matched.length === 0) {
    return `No tools matched ${JSON.stringify(query)}.\n${formatToolFlowNamespaceSummary(tools)}`;
  }

  if (matched.length === 1 && !Array.isArray(query)) {
    const single = matched[0]!;
    const flowOpts = resolveToolFlowOptions(single);
    const lines = [formatToolSignature(single, sigOpts)];
    if (single.usageHint) {
      lines.push(`Usage: ${clip(single.usageHint.replace(/\s+/g, ' ').trim(), 240)}`);
    }
    if (flowOpts?.example) {
      lines.push(`Example: ${clip(flowOpts.example.replace(/\s+/g, ' ').trim(), 240)}`);
    }
    return lines.join('\n');
  }

  return formatToolCatalogSignatures(matched, sigOpts);
}

const TASK_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'that',
  'this',
  'from',
  'into',
  'your',
  'have',
  'will',
  'should',
  'must',
  'need',
  'needs',
  'make',
  'please',
  'then',
  'when',
  'only',
  'also',
  'just',
  'about',
  'using',
]);

export interface PrimeToolFlowApisOptions extends CompactSignatureOptions {
  /** Maximum number of task-relevant tools to prime with inline signatures. Default: 8. */
  maxPrimedTools?: number | undefined;
  /** Include the full compact namespace index header. Default: true. */
  includeNamespaceSummary?: boolean | undefined;
}

export interface PrimedToolFlowApis {
  /** Ready-to-inject prompt block (namespace index + primed signatures). */
  prompt: string;
  /** Canonical names of tools primed for this task. */
  primedTools: string[];
  /** Namespaces represented among primed tools. */
  namespaces: string[];
}

/**
 * Prime a subagent or Loom worker with the compact namespace index plus
 * inline TypeScript signatures for only the tools relevant to `taskText`.
 * Deterministic, zero LLM calls, and stays well under ~2 KB even on an 80-tool
 * catalog.
 */
export function primeToolFlowApisForTask(
  tools: readonly ToolSummaryEntry[],
  taskText: string,
  opts: PrimeToolFlowApisOptions = {},
): PrimedToolFlowApis {
  const visible = visibleToolFlowTools(tools);
  const rawMaxPrimed = opts.maxPrimedTools;
  const maxPrimed =
    typeof rawMaxPrimed === 'number' && Number.isFinite(rawMaxPrimed)
      ? Math.max(0, Math.floor(rawMaxPrimed))
      : 8;
  const includeSummary = opts.includeNamespaceSummary !== false;
  const tokens = new Set(
    taskText
      .toLowerCase()
      .split(/[^a-z0-9_-]+/)
      .filter((tok) => tok.length >= 3 && !TASK_STOP_WORDS.has(tok)),
  );

  const scored: Array<{ tool: ToolSummaryEntry; score: number; ns?: string | undefined }> = [];
  if (tokens.size > 0 && maxPrimed > 0) {
    for (const tool of visible) {
      let score = 0;
      const lowerName = tool.name.toLowerCase();
      const parsed = splitNamespace(tool.name);
      const ns = parsed?.namespace.toLowerCase();

      if (tokens.has(lowerName) || tool.aliases?.some((a) => tokens.has(a.toLowerCase()))) {
        score += 10;
      }
      if (ns && tokens.has(ns)) {
        score += 6;
      }
      for (const seg of lowerName.split(/[-_]+/)) {
        if (seg.length >= 3 && tokens.has(seg)) score += 4;
      }
      if (tool.description) {
        const descLower = tool.description.toLowerCase();
        let descHits = 0;
        for (const tok of tokens) {
          if (descLower.includes(tok)) {
            descHits += 1;
            if (descHits >= 4) break;
          }
        }
        score += descHits;
      }
      if (score > 0) {
        scored.push({ tool, score, ns });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
  const chosen = scored.slice(0, maxPrimed);
  const primedTools = chosen.map((c) => c.tool.name);
  const namespaces = [...new Set(chosen.map((c) => c.ns).filter((n): n is string => Boolean(n)))];

  const sections: string[] = [];
  if (includeSummary) {
    sections.push(formatToolFlowNamespaceSummary(tools));
  }
  if (chosen.length > 0) {
    sections.push(
      `Primed for this task (${chosen.length}):\n${formatToolCatalogSignatures(
        chosen.map((c) => c.tool),
        { includeDescription: true, ...opts },
      )}`,
    );
  }
  return {
    prompt: sections.join('\n\n'),
    primedTools,
    namespaces,
  };
}

export interface CatalogCompressionMetrics {
  toolCount: number;
  structuredToolCount: number;
  jsonSchemaBytes: number;
  compactSignatureBytes: number;
  declarationBytes: number;
  namespaceSummaryBytes: number;
  signatureReductionPercent: number;
  declarationReductionPercent: number;
  namespaceReductionPercent: number;
}

/**
 * Measure UTF-8 byte compression from raw provider JSON tool definitions to
 * ToolFlow's compact signatures, ambient TypeScript declarations, and
 * namespace-only `api()` index.
 */
export function measureCatalogCompression(
  tools: readonly Pick<
    Tool,
    'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'
  >[],
  opts: CompactSignatureOptions = {},
): CatalogCompressionMetrics {
  const encoder = new TextEncoder();
  const providerPayload = tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
  const jsonSchemaBytes = encoder.encode(JSON.stringify(providerPayload)).length;
  const compactSignatureBytes = encoder.encode(formatToolCatalogSignatures(tools, opts)).length;
  const declarationBytes = encoder.encode(formatToolFlowDeclarations(tools, opts)).length;
  const namespaceSummaryBytes = encoder.encode(formatToolFlowNamespaceSummary(tools)).length;
  const pct = (compact: number): number =>
    jsonSchemaBytes === 0
      ? 0
      : Math.round(((jsonSchemaBytes - compact) / jsonSchemaBytes) * 1000) / 10;

  return {
    toolCount: tools.length,
    structuredToolCount: tools.filter((t) => t.outputSchema !== undefined).length,
    jsonSchemaBytes,
    compactSignatureBytes,
    declarationBytes,
    namespaceSummaryBytes,
    signatureReductionPercent: pct(compactSignatureBytes),
    declarationReductionPercent: pct(declarationBytes),
    namespaceReductionPercent: pct(namespaceSummaryBytes),
  };
}
