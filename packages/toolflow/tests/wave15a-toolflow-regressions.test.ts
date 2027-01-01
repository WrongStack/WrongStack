import { describe, expect, it } from 'vitest';
import { formatToolSignature, schemaToCompactType } from '../src/compact-signature.js';

describe('Wave 15A toolflow regressions (F1244)', () => {
  it('F1244: formatToolSignature and schemaToCompactType handle properties: null and non-array required without throwing', () => {
    const sig = formatToolSignature({
      name: 'bad_tool',
      description: 'd',
      inputSchema: { type: 'object', properties: null as unknown as Record<string, unknown> },
    });
    expect(sig).toContain('bad_tool(');

    const compact = schemaToCompactType({
      type: 'object',
      properties: { a: { type: 'string' } },
      required: true as unknown as string[],
    });
    expect(compact).toBe('{ a?: string }');
  });
});
