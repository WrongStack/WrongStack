import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { JSONSchema } from '@wrongstack/contracts/types';
import { validateAgainstSchema } from '@wrongstack/core/utils';
import { describe, expect, it } from 'vitest';
import { checkMcpToolDeclarability, wrapMCPTool } from '../src/wrap-tool.js';

const schemaPath = path.resolve(import.meta.dirname, '../schemas/mcp.schema.json');
const rawSchema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Record<string, unknown>;
const serverSchema = (rawSchema['$defs'] as Record<string, JSONSchema>)['mcpServer']!;

describe('mcp.schema.json', () => {
  it('is a valid JSON Schema 2020-12 document with mcpServers definition', () => {
    expect(rawSchema['$schema']).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(rawSchema['$id']).toBe('https://wrongstack.com/schemas/mcp.schema.json');
    expect(rawSchema['required']).toEqual(['mcpServers']);
    expect(serverSchema).toBeDefined();
  });

  it('accepts valid stdio and stateless 2026-07-28 HTTP server definitions', () => {
    expect(
      validateAgainstSchema(
        {
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
          env: { LOG_LEVEL: 'info' },
          enabled: true,
        },
        serverSchema,
      ).ok,
    ).toBe(true);

    expect(
      validateAgainstSchema(
        {
          transport: 'streamable-http',
          protocol: '2026-07-28',
          url: 'https://mcp.example.com/v1',
          headers: { Authorization: 'Bearer ${MCP_TOKEN}' },
          timeoutMs: 15_000,
        },
        serverSchema,
      ).ok,
    ).toBe(true);
  });

  it('rejects server definitions missing both command and url or using an invalid protocol', () => {
    expect(validateAgainstSchema({ enabled: true }, serverSchema).ok).toBe(false);
    expect(
      validateAgainstSchema(
        { url: 'https://mcp.example.com', protocol: '1999-01-01' },
        serverSchema,
      ).ok,
    ).toBe(false);
  });
});

describe('MCP tool declarability & titled content block rendering', () => {
  it('flags provider-hostile MCP tool names and top-level combinator schemas', () => {
    expect(
      checkMcpToolDeclarability({
        name: 'search_issues',
        inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
      }),
    ).toEqual({ declarable: true, issues: [] });

    const bad = checkMcpToolDeclarability({
      name: 'bad tool/name!',
      inputSchema: { anyOf: [{ type: 'object' }], $ref: '#/$defs/x' },
    });
    expect(bad.declarable).toBe(false);
    expect(bad.issues.length).toBeGreaterThanOrEqual(3);
  });

  it('preserves titles, mimeTypes, descriptions, and blob sizes in MCP content blocks', async () => {
    const fakeClient = {
      async callTool() {
        return {
          content: [
            { type: 'text', title: 'Summary', text: 'All checks green.' },
            {
              type: 'resource_link',
              title: 'API Spec',
              uri: 'https://example.com/openapi.yaml',
              mimeType: 'application/yaml',
              description: 'OpenAPI v3 spec',
            },
            {
              type: 'resource',
              resource: {
                title: 'Diagram',
                uri: 'file:///diagram.png',
                mimeType: 'image/png',
                blob: 'A'.repeat(4096),
              },
            },
          ],
        };
      },
    };
    const wrapped = wrapMCPTool(
      'docs',
      { name: 'fetch_doc', description: 'Fetch doc', inputSchema: { type: 'object' } },
      fakeClient as never,
    );
    const out = await wrapped.execute({}, {} as never, { signal: new AbortController().signal });
    expect(out).toContain('[Summary]\nAll checks green.');
    expect(out).toContain(
      '[resource link: "API Spec" (https://example.com/openapi.yaml, application/yaml) — OpenAPI v3 spec]',
    );
    expect(out).toContain(
      '[resource "Diagram" (file:///diagram.png): image/png, ~3 KB — binary payload not inlined]',
    );
  });
});
