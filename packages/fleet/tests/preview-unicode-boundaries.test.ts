import { expect, it } from 'vitest';
import { skillCompanionCandidates } from '../src/skill-companion-policy.js';

it('skillCompanionCandidates preserves UTF-16 at the 220-unit boundary (F4249)', async () => {
  const render = async (x: string) =>
    skillCompanionCandidates([{ name: 'skill', description: x } as never], [], () => false, 1)[0]!
      .description;
  const prefix = 'a'.repeat(219);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
