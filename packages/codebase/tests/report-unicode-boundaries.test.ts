import { expect, it } from 'vitest';
import { buildBm25Index } from '../src/bm25.js';
import { parseGeneric } from '../src/generic-parser.js';
import { parseInfraArtifact } from '../src/infra-parser.js';

it('extractSnippet preserves UTF-16 at the 80-unit boundary (F4269)', async () => {
  const render = async (x: string) =>
    buildBm25Index([{ id: 1, text: x } as never]).extractSnippet(1, ['absent']);
  const prefix = 'a'.repeat(79);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('parseGeneric preserves UTF-16 at the 490-unit boundary (F4270)', async () => {
  const render = async (x: string) =>
    parseGeneric({ file: 'a.py', lang: 'python', content: 'class A: #' + x } as never).symbols[0]!
      .signature;
  const prefix = 'a'.repeat(489);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('makeSym preserves UTF-16 at the 494-unit boundary (F4271)', async () => {
  const render = async (x: string) =>
    parseInfraArtifact({ file: 'Dockerfile', content: 'ARG A=' + x }).symbols[0]!.signature;
  const prefix = 'a'.repeat(493);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
it('makeSym preserves UTF-16 at the 992-unit boundary (F4271)', async () => {
  const render = async (x: string) =>
    parseInfraArtifact({ file: 'Dockerfile', content: 'ARG A=' + x }).symbols[0]!.text;
  const prefix = 'a'.repeat(991);
  const result = await render(prefix + '🚀' + 'z'.repeat(32));
  expect(result).toContain(prefix);
  expect(result).not.toMatch(/[\uD800-\uDFFF]/u);
  expect(result).not.toContain('�');
});
