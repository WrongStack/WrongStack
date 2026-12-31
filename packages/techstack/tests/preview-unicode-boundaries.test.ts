import { expect, it } from 'vitest';
import { createVulnerabilityFinding } from '../src/service/finding-factory.js';

it('createVulnerabilityFinding preserves UTF-16 at the 119-unit boundary (F4254)', async () => {
  const render = async (x: string) =>
    createVulnerabilityFinding('a', [{ id: 'a', severity: 'high', summary: x } as never]).rationale;
  const prefix = 'a'.repeat(118);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
