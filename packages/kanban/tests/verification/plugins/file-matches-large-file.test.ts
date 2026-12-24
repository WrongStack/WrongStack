import { expect, it } from 'vitest';
import type { KanbanCheck } from '../../../src/types.js';
import { FileMatchesPlugin } from '../../../src/verification/plugins/file-matches.js';
import type { VerificationContext } from '../../../src/verification/verification-context.js';

const FILLER_LINES = 3000;
const filler = `${'x'.repeat(40)}\n`.repeat(FILLER_LINES); // ~123k characters

function verify(content: string, pattern: string, flags?: string) {
  const check = {
    id: 'c1',
    type: 'file_matches',
    description: 'big file',
    notes: JSON.stringify({ file: 'big.ts', pattern, ...(flags ? { flags } : {}) }),
  } as unknown as KanbanCheck;
  const context = { readFile: async () => content } as unknown as VerificationContext;
  return new FileMatchesPlugin().verify(check, context);
}

// The regex subject is cut at 64k characters; a match behind the cut was
// reported as "not found in file", so a finished card could never pass.
it('finds a match behind the first 64k characters and names its line', async () => {
  const result = await verify(`${filler}export const done = true;\n`, 'export const done');
  expect(result.status).toBe('passed');
  expect(result.evidence).toMatchObject({ matched: true, lineNumbers: [FILLER_LINES + 1] });
});

it('finds a match on the very line the cut falls in', async () => {
  const head = `${'y'.repeat(64 * 1024 - 10)}\n`;
  const result = await verify(`${head}a line with the needle\n`, 'needle');
  expect(result.status).toBe('passed');
  expect(result.evidence).toMatchObject({ lineNumbers: [2] });
});

it('still fails when the whole large file lacks the pattern', async () => {
  const result = await verify(filler, 'export const done');
  expect(result.status).toBe('failed');
  expect(result.error).toContain('not found in big.ts');
});

it.each([
  ['^needle', undefined], // start of FILE, not of a line
  ['needle$', undefined],
  ['(?<!x\\n)needle', undefined],
  ['x\\nneedle', undefined],
])('does not pass or call %s absent when only part could be searched', async (pattern, flags) => {
  const result = await verify(`${filler}needle\n${filler}`, pattern, flags);
  expect(result.status).toBe('error');
  expect(result.error).toContain('65536');
});

it('treats anchors as line anchors under the m flag', async () => {
  const result = await verify(`${filler}needle\n${filler}`, '^needle$', 'm');
  expect(result.status).toBe('passed');
});
