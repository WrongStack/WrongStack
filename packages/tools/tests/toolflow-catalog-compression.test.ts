import { formatToolFlowDeclarations, measureCatalogCompression } from '@wrongstack/toolflow';
import { describe, expect, it } from 'vitest';
import { builtinTools } from '../src/builtin.js';

describe('ToolFlow v2 catalog compression benchmark (builtinTools)', () => {
  it('compresses the real built-in tool catalog by >75% for signatures and >70% for ambient declarations', () => {
    const metrics = measureCatalogCompression(builtinTools);

    expect(metrics.toolCount).toBeGreaterThanOrEqual(50);
    expect(metrics.jsonSchemaBytes).toBeGreaterThan(50_000);
    expect(metrics.signatureReductionPercent).toBeGreaterThanOrEqual(75);
    expect(metrics.declarationReductionPercent).toBeGreaterThanOrEqual(70);
    expect(metrics.declarationBytes).toBeLessThan(25_000);
    expect(metrics.namespaceReductionPercent).toBeGreaterThanOrEqual(95);
    expect(metrics.namespaceSummaryBytes).toBeLessThan(3_000);

    const dts = formatToolFlowDeclarations(builtinTools);
    expect(dts).toContain('declare const tools: {');
    expect(dts).toContain('json(name: string, input?: Record<string, unknown>): Promise<unknown>;');
    expect(dts).toContain('declare function api(query?: string | string[]): string;');
    expect(dts).toContain('declare function mapConcurrent');
  });
});
