import { expect, it } from 'vitest';
import { payloadFacts } from '../src/features/events/model.js';

it('shortValue preserves UTF-16 at the 79-unit boundary (F4279)', async () => {
  const render = async (x: string) => payloadFacts({ message: x })[0]!.value;
  const prefix = 'a'.repeat(78);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
