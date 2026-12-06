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
  if (!schema || typeof schema !== 'object') return 'unknown';
  if (depth >= maxDepth) {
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
    const requiredSet = new Set(schema.required ?? []);
    // Put required properties first so they are never truncated.
    const sorted = [...entries].sort(([a], [b]) => {
      const aReq = requiredSet.has(a) ? 0 : 1;
      const bReq = requiredSet.has(b) ? 0 : 1;
      return aReq - bReq;
    });
    const shown = sorted.slice(0, maxProperties).map(([key, propSchema]) => {
      const opt = requiredSet.has(key) ? '' : '?';
      const propType = schemaToCompactType(propSchema, depth + 1, maxDepth, maxProperties);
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

function truncateDescription(text: string | undefined): string {
  if (!text) return '';
  const singleLine = text.replace(/\s+/g, ' ').trim();
  if (singleLine.length <= MAX_DESCRIPTION_CHARS) return singleLine;
  // The signature block goes to the model: never end on the high half of a surrogate pair.
  let end = MAX_DESCRIPTION_CHARS - 1;
  const last = singleLine.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${singleLine.slice(0, end).trimEnd()}…`;
}

/**
 * Format a single tool into a compact TypeScript call signature.
 *
 * Example:
 * `read(input: { path: string; offset?: number; limit?: number }): Promise<string> // data: { raw_text?: string; truncated?: boolean }`
 */
export function formatToolSignature(
  tool: Pick<Tool, 'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'>,
  opts: CompactSignatureOptions = {},
): string {
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxProperties = opts.maxProperties ?? DEFAULT_MAX_PROPERTIES;
  const hasProps =
    tool.inputSchema?.properties !== undefined &&
    Object.keys(tool.inputSchema.properties).length > 0;
  const hasRequired = (tool.inputSchema?.required?.length ?? 0) > 0;
  const inputType = schemaToCompactType(tool.inputSchema, 0, maxDepth, maxProperties);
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
    const desc = truncateDescription(tool.description);
    if (desc) tags.push(desc);
  }
  const suffix = tags.length > 0 ? ` // ${tags.join(' | ')}` : '';
  return `${tool.name}(${param}): Promise<string>${suffix}`;
}

/**
 * Format a catalog of tools into a compact multi-line signature block.
 */
export function formatToolCatalogSignatures(
  tools: readonly Pick<
    Tool,
    'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'
  >[],
  opts: CompactSignatureOptions = {},
): string {
  return tools.map((tool) => formatToolSignature(tool, opts)).join('\n');
}

function formatParam(
  tool: Pick<Tool, 'inputSchema'>,
  maxDepth: number,
  maxProperties: number,
): string {
  const hasProps =
    tool.inputSchema?.properties !== undefined &&
    Object.keys(tool.inputSchema.properties).length > 0;
  const hasRequired = (tool.inputSchema?.required?.length ?? 0) > 0;
  const inputType = schemaToCompactType(tool.inputSchema, 0, maxDepth, maxProperties);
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
  tools: readonly Pick<
    Tool,
    'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'
  >[],
  opts: CompactSignatureOptions = {},
): string {
  const maxDepth = opts.maxDepth ?? DEFAULT_MAX_DEPTH;
  const maxProperties = opts.maxProperties ?? DEFAULT_MAX_PROPERTIES;
  const allNames = new Set(tools.map((t) => t.name));
  const occupiedTop = new Set<string>([...RESERVED_HELPERS, ...allNames]);

  const topLines: string[] = [
    '  call(name: string, input?: Record<string, unknown>): Promise<string>;',
    '  json(name: string, input?: Record<string, unknown>): Promise<unknown>;',
    '  names(): string[];',
    '  signatures(filter?: string | string[]): string;',
    '  describe(name: string): unknown;',
  ];

  const namespaces = new Map<string, Array<{ method: string; tool: (typeof tools)[number] }>>();
  for (const tool of tools) {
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
  const structured = tools.filter((t) => t.outputSchema !== undefined);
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

  const byName = new Map(tools.map((t) => [t.name, t]));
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
      const llmInputType = schemaToCompactType(llmTool.inputSchema, 0, maxDepth, maxProperties);
      modelLines.push(`  complete(input: string | ${llmInputType}): Promise<unknown>;`);
    }
    if (councilTool) {
      const councilInputType = schemaToCompactType(
        councilTool.inputSchema,
        0,
        maxDepth,
        maxProperties,
      );
      modelLines.push(`  council(input: string | ${councilInputType}): Promise<unknown>;`);
    }
    declarations.push('declare const models: {', ...modelLines, '};');
  }

  declarations.push(
    'declare function mapConcurrent<T, R>(items: Iterable<T>, concurrency: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]>;',
  );
  return declarations.join('\n');
}

export interface CatalogCompressionMetrics {
  toolCount: number;
  structuredToolCount: number;
  jsonSchemaBytes: number;
  compactSignatureBytes: number;
  declarationBytes: number;
  signatureReductionPercent: number;
  declarationReductionPercent: number;
}

/**
 * Measure UTF-8 byte compression from raw provider JSON tool definitions to
 * ToolFlow's compact signatures and ambient TypeScript declarations.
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
    signatureReductionPercent: pct(compactSignatureBytes),
    declarationReductionPercent: pct(declarationBytes),
  };
}
