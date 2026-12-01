import type { Tool } from '@wrongstack/contracts/types';
import { ToolValidationError } from '@wrongstack/contracts/types';
import {
  codebaseIncomingCallsTool,
  type IncomingCallsOutput,
} from './codebase-incoming-calls-tool.js';
import {
  codebaseOutgoingCallsTool,
  type OutgoingCallsOutput,
} from './codebase-outgoing-calls-tool.js';

export type CodebaseCallsDirection = 'incoming' | 'outgoing' | 'both';

export interface CodebaseCallsInput {
  symbol: string;
  direction?: CodebaseCallsDirection | undefined;
  file?: string | undefined;
  limit?: number | undefined;
  transitive?: boolean | undefined;
}

export interface CodebaseCallsOutput {
  symbol: string;
  direction: CodebaseCallsDirection;
  incoming?: IncomingCallsOutput | undefined;
  outgoing?: OutgoingCallsOutput | undefined;
  total: number;
}

const VALID_DIRECTIONS: ReadonlySet<string> = new Set(['incoming', 'outgoing', 'both']);

export const codebaseCallsTool: Tool<CodebaseCallsInput, CodebaseCallsOutput> = {
  name: 'codebase-calls',
  aliases: ['codebase-incoming-calls'],
  category: 'Project',
  icon: 'index',
  description:
    'Find indexed call sites for a named function, method, or type in either direction: ' +
    'incoming (callers), outgoing (callees), or both in a single call. ' +
    'Prefer this over separate incoming/outgoing lookups when exploring call-graph impact or dependencies.',
  usageHint:
    'UNIFIED CALL-GRAPH LOOKUP:\n\n' +
    '- `direction: "incoming"` (default) finds who calls the symbol.\n' +
    '- `direction: "outgoing"` finds what the symbol calls.\n' +
    '- `direction: "both"` runs both queries in parallel in one tool call.\n' +
    '- Pass `file` to disambiguate when multiple symbols share a name, and `transitive: true` for multi-hop chains.',
  selection: {
    doNotUseWhen:
      'you also need impacted test discovery and risk scoring, or full multi-hop entry-point execution flow tracing.',
    useInstead: ['codebase-impact-analysis', 'codebase-flow-trace'],
  },
  permission: 'auto',
  mutating: false,
  capabilities: ['fs.read'],
  timeoutMs: 35_000,
  inputSchema: {
    type: 'object',
    properties: {
      symbol: {
        type: 'string',
        description: 'The function/method/type name to inspect in the call graph.',
      },
      direction: {
        type: 'string',
        enum: ['incoming', 'outgoing', 'both'],
        description:
          'Call-graph direction: "incoming" (callers, default), "outgoing" (callees), or "both".',
        default: 'incoming',
      },
      file: {
        type: 'string',
        description: 'Scope to a specific file when multiple symbols share the same name.',
      },
      limit: {
        type: 'integer',
        description: 'Maximum call sites to return per direction (default 50, max 200).',
        minimum: 1,
        maximum: 200,
      },
      transitive: {
        type: 'boolean',
        description:
          'When true, traverse the full transitive call chain (default false). Cycle-safe via SQL recursive CTE.',
        default: false,
      },
    },
    required: ['symbol'],
    additionalProperties: false,
  },
  outputSchema: {
    type: 'object',
    properties: {
      symbol: { type: 'string' },
      direction: { type: 'string', enum: ['incoming', 'outgoing', 'both'] },
      incoming: { type: 'object' },
      outgoing: { type: 'object' },
      total: { type: 'integer', minimum: 0 },
    },
    required: ['symbol', 'direction', 'total'],
  },
  async execute(input, ctx, opts) {
    if (!input?.symbol || typeof input.symbol !== 'string' || !input.symbol.trim()) {
      throw new ToolValidationError({
        message: 'codebase-calls: symbol is required and cannot be empty',
        field: 'symbol',
      });
    }
    const direction = (input.direction ?? 'incoming') as CodebaseCallsDirection;
    if (!VALID_DIRECTIONS.has(direction)) {
      throw new ToolValidationError({
        message: `codebase-calls: invalid direction "${String(input.direction)}". Expected incoming, outgoing, or both.`,
        field: 'direction',
      });
    }

    const query = {
      symbol: input.symbol,
      ...(input.file !== undefined ? { file: input.file } : {}),
      ...(input.limit !== undefined ? { limit: input.limit } : {}),
      ...(input.transitive !== undefined ? { transitive: input.transitive } : {}),
    };

    if (direction === 'incoming') {
      const incoming = await codebaseIncomingCallsTool.execute(query, ctx, opts);
      return {
        symbol: input.symbol,
        direction,
        incoming,
        total: incoming.total,
      };
    }

    if (direction === 'outgoing') {
      const outgoing = await codebaseOutgoingCallsTool.execute(query, ctx, opts);
      return {
        symbol: input.symbol,
        direction,
        outgoing,
        total: outgoing.total,
      };
    }

    const [incoming, outgoing] = await Promise.all([
      codebaseIncomingCallsTool.execute(query, ctx, opts),
      codebaseOutgoingCallsTool.execute(query, ctx, opts),
    ]);
    return {
      symbol: input.symbol,
      direction,
      incoming,
      outgoing,
      total: incoming.total + outgoing.total,
    };
  },
};
