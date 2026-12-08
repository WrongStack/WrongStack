import { describe, expect, it } from 'vitest';
import {
  formatToolCatalogSignatures,
  formatToolFlowDeclarations,
  formatToolFlowNamespaceSummary,
  formatToolSignature,
  primeToolFlowApisForTask,
  queryToolFlowApi,
} from '../src/compact-signature.js';

describe('ToolFlow / codemode per-tool options', () => {
  const tools: Parameters<typeof formatToolCatalogSignatures>[0] = [
    {
      name: 'git_diff',
      description: 'Long verbose default description for direct tool calls',
      mutating: false,
      inputSchema: {
        type: 'object' as const,
        properties: {
          ref: { type: 'string' },
          verboseDebug: { type: 'boolean' },
        },
      },
      toolflow: {
        description: 'Compact diff helper for scripts',
        inputSchema: {
          type: 'object' as const,
          properties: { ref: { type: 'string' } },
          required: ['ref'],
        },
        example: 'await tools.git.diff({ ref: "HEAD~1" })',
      },
    },
    {
      name: 'db_query',
      description: 'Default DB query description',
      mutating: false,
      inputSchema: { type: 'object' as const, properties: { sql: { type: 'string' } } },
      codemode: {
        description: 'Run parameterized SQL in ToolFlow',
        example: 'await tools.db.query({ sql: "SELECT 1" })',
      },
    },
    {
      name: 'internal_ui_only',
      description: 'Hidden from ToolFlow scripts',
      mutating: false,
      inputSchema: { type: 'object' as const, properties: {} },
      toolflow: { hidden: true },
    },
  ];

  it('applies toolflow and codemode description/schema overrides in signatures', () => {
    const sig = formatToolSignature(tools[0]!, { includeDescription: true });
    expect(sig).toContain('Compact diff helper for scripts');
    expect(sig).not.toContain('verboseDebug');
    expect(sig).toContain('ref: string');

    const dbSig = formatToolSignature(tools[1]!, { includeDescription: true });
    expect(dbSig).toContain('Run parameterized SQL in ToolFlow');
  });

  it('excludes hidden tools from namespace summaries, catalog signatures, and task priming', () => {
    const summary = formatToolFlowNamespaceSummary(tools);
    expect(summary).toContain('ToolFlow API (2 tools)');
    expect(summary).not.toContain('internal_ui_only');

    const catalog = formatToolCatalogSignatures(tools);
    expect(catalog).not.toContain('internal_ui_only');

    const primed = primeToolFlowApisForTask(tools, 'inspect internal_ui_only and git diff');
    expect(primed.primedTools).toContain('git_diff');
    expect(primed.primedTools).not.toContain('internal_ui_only');
  });

  it('surfaces one-line usage examples in queryToolFlowApi for single-tool lookups', () => {
    const out = queryToolFlowApi(tools, 'git_diff');
    expect(out).toContain('Example: await tools.git.diff({ ref: "HEAD~1" })');

    const dbOut = queryToolFlowApi(tools, 'db_query');
    expect(dbOut).toContain('Example: await tools.db.query({ sql: "SELECT 1" })');
  });

  it('applies hidden and inputSchema overrides in formatToolFlowDeclarations', () => {
    const decls = formatToolFlowDeclarations(tools);
    expect(decls).not.toContain('internal');
    expect(decls).not.toContain('verboseDebug');
    expect(decls).toContain('ref: string');
  });
});
