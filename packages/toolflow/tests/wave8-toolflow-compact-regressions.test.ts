import { describe, expect, it } from 'vitest';
import { primeToolFlowApisForTask, schemaToCompactType } from '../src/compact-signature.js';

describe('Wave 8 ToolFlow regressions (F1093)', () => {
  it('F1093: handles NaN maxPrimedTools and NaN depth safely', () => {
    const readTool = {
      name: 'read',
      description: 'Read a file from disk',
      inputSchema: { type: 'object', properties: { path: { type: 'string' } } },
    };
    const primed = primeToolFlowApisForTask([readTool as never], 'read file', {
      maxPrimedTools: Number.NaN,
    });
    expect(primed.primedTools).toHaveLength(1);

    const cyclic: Record<string, unknown> = { type: 'array' };
    cyclic.items = cyclic;
    expect(() => schemaToCompactType(cyclic as never, Number.NaN)).not.toThrow();
  });
});
