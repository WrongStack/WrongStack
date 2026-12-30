import { describe, expect, it } from 'vitest';
import { schemaToCompactType } from '../src/compact-signature.js';

describe('schemaToCompactType non-finite bounds (F73, F74)', () => {
  it('terminates safely on cyclic schemas when maxDepth is NaN', () => {
    const cyclic: Record<string, unknown> = { type: 'array' };
    cyclic.items = cyclic;
    const result = schemaToCompactType(cyclic as any, 0, Number.NaN, 8);
    expect(typeof result).toBe('string');
    expect(result.endsWith('[]')).toBe(true);
  });

  it('preserves required properties when maxProperties is NaN', () => {
    const schema = {
      type: 'object',
      required: ['id'],
      properties: {
        id: { type: 'string' },
        label: { type: 'string' },
      },
    };
    const result = schemaToCompactType(schema as any, 0, 3, Number.NaN);
    expect(result).toContain('id: string');
  });
});
