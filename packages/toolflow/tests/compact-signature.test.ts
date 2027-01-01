import type { Tool } from '@wrongstack/contracts/types';
import { describe, expect, it } from 'vitest';
import {
  formatToolCatalogSignatures,
  formatToolFlowDeclarations,
  formatToolFlowNamespaceSummary,
  formatToolSignature,
  measureCatalogCompression,
  primeToolFlowApisForTask,
  queryToolFlowApi,
  schemaToCompactType,
} from '../src/compact-signature.js';

describe('compact-signature', () => {
  it('renders primitives, enums, unions, arrays, and required-first objects', () => {
    expect(
      schemaToCompactType({
        type: 'object',
        properties: {
          optionalFlag: { type: 'boolean' },
          mode: { enum: ['fast', 'deep'] },
          path: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
        },
        required: ['path'],
      }),
    ).toBe('{ path: string; optionalFlag?: boolean; mode?: "fast" | "deep"; tags?: string[] }');
  });

  it('formats a tool signature with structured data and mutating tags', () => {
    const tool: Pick<Tool, 'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'> = {
      name: 'edit',
      description: 'Edit a file in place.',
      mutating: true,
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string' },
          target: { type: 'string' },
          replacement: { type: 'string' },
        },
        required: ['path', 'target', 'replacement'],
      },
      outputSchema: {
        type: 'object',
        properties: { changed: { type: 'boolean' } },
        required: ['changed'],
      },
    };
    expect(formatToolSignature(tool, { includeDescription: true })).toBe(
      'edit(input: { path: string; target: string; replacement: string }): Promise<string> // data: { changed: boolean } | mutating | Edit a file in place.',
    );
  });

  it('never cuts a long description through an emoji at the 80-char cap', () => {
    // The cap was `slice(0, 79)`: the emoji's high half sits at index 78.
    const description = `${'d'.repeat(78)}😀 and a long tail of description text`;
    const signature = formatToolSignature(
      {
        name: 'demo',
        description,
        mutating: false,
        inputSchema: { type: 'object', properties: {} },
      },
      { includeDescription: true },
    );
    expect(signature).not.toMatch(
      /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
    );
    expect(signature.endsWith(`${'d'.repeat(78)}…`)).toBe(true);
  });

  it('truncates wide object schemas cleanly without dropping required keys', () => {
    const properties: Record<string, { type: string }> = {};
    for (let i = 0; i < 15; i++) properties[`opt_${i}`] = { type: 'string' };
    properties.req_id = { type: 'string' };
    const rendered = formatToolCatalogSignatures(
      [
        {
          name: 'wide',
          description: 'Wide schema',
          mutating: false,
          inputSchema: { type: 'object', properties, required: ['req_id'] },
        },
      ],
      { maxProperties: 4 },
    );
    expect(rendered).toContain('req_id: string');
    expect(rendered).toContain('/* +12 more */');
  });

  it('renders grouped ambient TypeScript declarations matching runtime ToolFlow surface', () => {
    const tools: Array<
      Pick<Tool, 'name' | 'inputSchema' | 'outputSchema' | 'description' | 'mutating'>
    > = [
      {
        name: 'read',
        description: 'Read file content from workspace.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' }, limit: { type: 'integer' } },
          required: ['path'],
        },
        outputSchema: {
          type: 'object',
          properties: { raw_text: { type: 'string' }, truncated: { type: 'boolean' } },
        },
      },
      {
        name: 'codebase-search',
        description: 'Search indexed codebase symbols.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' }, limit: { type: 'integer' } },
          required: ['query'],
        },
        outputSchema: {
          type: 'object',
          properties: { total: { type: 'integer' } },
          required: ['total'],
        },
      },
      {
        name: 'codebase-impact-analysis',
        description: 'Analyze callers and affected tests for a symbol.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { symbol: { type: 'string' } },
          required: ['symbol'],
        },
        outputSchema: {
          type: 'object',
          properties: { riskLevel: { enum: ['low', 'medium', 'high'] } },
          required: ['riskLevel'],
        },
      },
    ];

    const dts = formatToolFlowDeclarations(tools);
    expect(dts).toContain('declare const tools: {');
    expect(dts).toContain('read(input: { path: string; limit?: number }): Promise<string>;');
    expect(dts).toContain('codebase: {');
    expect(dts).toContain('search(input: { query: string; limit?: number }): Promise<string>;');
    expect(dts).toContain('impactAnalysis(input: { symbol: string }): Promise<string>;');
    expect(dts).toContain('data: {');
    expect(dts).toContain(
      'search(input: { query: string; limit?: number }): Promise<{ total: number }>;',
    );
    expect(dts).toContain('declare function mapConcurrent');

    const metrics = measureCatalogCompression(tools);
    expect(metrics.toolCount).toBe(3);
    expect(metrics.structuredToolCount).toBe(3);
    expect(metrics.compactSignatureBytes).toBeLessThan(metrics.jsonSchemaBytes);
    expect(metrics.signatureReductionPercent).toBeGreaterThan(40);
    expect(dts).toContain('json(name: string, input?: Record<string, unknown>): Promise<unknown>;');
    expect(dts).not.toContain('declare const models:');
  });

  it('emits declare const models when helper model tools are in the catalog', () => {
    const dts = formatToolFlowDeclarations([
      {
        name: 'jev',
        description: 'Decision specialist',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { state: { type: 'string' } },
          required: ['state'],
        },
      },
      {
        name: 'llm',
        description: 'One-shot LLM',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { userPrompt: { type: 'string' }, system: { type: 'string' } },
        },
      },
      {
        name: 'council',
        description: 'Multi-persona council',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { question: { type: 'string' } },
          required: ['question'],
        },
      },
    ]);
    expect(dts).toContain('declare const models: {');
    expect(dts).toContain('classify(input: { state: string }): Promise<unknown>;');
    expect(dts).toContain(
      'complete(input: string | { userPrompt?: string; system?: string }): Promise<unknown>;',
    );
    expect(dts).toContain('council(input: string | { question: string }): Promise<unknown>;');
    expect(dts).toContain('declare function api(query?: string | string[]): string;');
  });

  it('renders namespace summaries and answers api() queries by namespace, tool name, or keyword', () => {
    const catalog = [
      {
        name: 'read',
        description: 'Read file lines.',
        usageHint: 'Provide path and optional offset/limit.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
        },
      },
      {
        name: 'codebase-search',
        description: 'Search indexed codebase symbols.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string' } },
          required: ['query'],
        },
      },
      {
        name: 'codebase-skeleton',
        description: 'Print structural skeleton of a file.',
        mutating: false,
        inputSchema: {
          type: 'object',
          properties: { file: { type: 'string' } },
          required: ['file'],
        },
      },
      {
        name: 'jev',
        description: 'Decision classifier.',
        mutating: false,
        inputSchema: { type: 'object', properties: { state: { type: 'string' } } },
      },
    ];

    const summary = formatToolFlowNamespaceSummary(catalog);
    expect(summary).toContain('ToolFlow API (4 tools)');
    expect(summary).toContain('- core (2): jev, read');
    expect(summary).toContain('- codebase (2): search, skeleton');
    expect(summary).toContain('- models (1): available, classify');

    expect(queryToolFlowApi(catalog)).toBe(summary);
    expect(queryToolFlowApi(catalog, 'codebase')).toContain('codebase-search(');
    expect(queryToolFlowApi(catalog, 'codebase')).toContain('codebase-skeleton(');
    expect(queryToolFlowApi(catalog, 'read')).toContain(
      'Usage: Provide path and optional offset/limit.',
    );
    expect(queryToolFlowApi(catalog, 'models')).toContain('jev(');
    expect(queryToolFlowApi(catalog, ['read', 'codebase-skeleton'])).toContain(
      'codebase-skeleton(',
    );
    expect(queryToolFlowApi(catalog, 'nonexistent-xyz')).toContain('No tools matched');

    const metrics = measureCatalogCompression(catalog);
    expect(metrics.namespaceSummaryBytes).toBeLessThan(metrics.jsonSchemaBytes);
    expect(metrics.namespaceReductionPercent).toBeGreaterThan(0);

    const primed = primeToolFlowApisForTask(
      catalog,
      'Search the codebase symbols and inspect the file skeleton.',
      { maxPrimedTools: 2 },
    );
    expect(primed.primedTools).toEqual(['codebase-search', 'codebase-skeleton']);
    expect(primed.namespaces).toEqual(['codebase']);
    expect(primed.prompt).toContain('ToolFlow API (4 tools)');
    expect(primed.prompt).toContain('Primed for this task (2):');
  });
});

describe('api() usage and example lines', () => {
  it.each([238, 239, 240])('never end inside a surrogate pair (emoji at %i)', (at) => {
    const text = `${'a'.repeat(at)}\u{1F600} tail`;
    const tool = {
      name: 'read',
      description: 'Read.',
      inputSchema: { type: 'object' as const },
      mutating: false,
      usageHint: text,
      toolflow: { example: text },
    };
    const answer = queryToolFlowApi([tool], 'read');
    expect(answer).toContain(`Usage: ${'a'.repeat(at)}`);
    expect(answer.isWellFormed()).toBe(true);
  });
});
