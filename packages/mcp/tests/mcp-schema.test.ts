import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import type { JSONSchema } from '@wrongstack/contracts/types';
import { validateAgainstSchema } from '@wrongstack/core/utils';
import { describe, expect, it } from 'vitest';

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
