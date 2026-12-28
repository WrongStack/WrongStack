import { expect, it } from 'vitest';
import { parseGitNameStatus, parseGitNumstat } from '../src/verification/test-output-parser.js';

it.each([
  [String.raw`"src/\304\237.ts"`, 'src/ğ.ts'],
  [String.raw`"tab\tname.ts"`, 'tab\tname.ts'],
  [String.raw`"quote\"name.ts"`, 'quote"name.ts'],
])('decodes Git quoted path %s', (quoted, path) => {
  const operations = parseGitNameStatus(`A\t${quoted}\n`);
  expect([...operations.keys()]).toEqual([path]);
  expect(parseGitNumstat(`1\t0\t${quoted}\n`, operations)).toEqual([
    { path, operation: 'create', linesAdded: 1, linesRemoved: 0 },
  ]);
});
