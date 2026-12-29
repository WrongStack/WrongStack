import { expect, it } from 'vitest';
import { parseSymbols } from '../src/json-parser.js';

function scan(content: string, file = 'x.json', maxSymbols?: number) {
  return parseSymbols({ file, lang: 'json', content, maxSymbols }).symbols;
}

it('respects a zero symbol budget', () => {
  expect(scan('{}', 'x.json', 0)).toEqual([]);
});

it('locates the opening brace after trivia', () => {
  expect(scan('  {}')[0]?.col).toBe(2);
});

it('ends JSONC comments on bare carriage returns', () => {
  expect(scan('// note\r{"a":1}')[1]?.line).toBe(2);
});

it('recognizes decoded schema markers but ignores ordinary values', () => {
  expect(scan('{"\\u0024defs":{"A":{}}}')).toContainEqual(
    expect.objectContaining({ name: 'A', kind: 'schema' }),
  );
  expect(scan('{"note":"openapi","schemas":{"A":{}}}').some((s) => s.name === 'A')).toBe(false);
});

it('visits definitions inside schema alternatives', () => {
  expect(scan('{"$schema":"s","anyOf":[{"$defs":{"A":{}}}]}').some((s) => s.name === 'A')).toBe(
    true,
  );
});

it('escapes decoded quotes in signatures', () => {
  expect(scan(JSON.stringify({ 'a"b': 2 }))[1]?.signature).toBe(JSON.stringify('a"b') + ': ...');
});

it('indexes compiler options in tsconfig.jsonc', () => {
  expect(
    scan('{"compilerOptions":{"strict":true}}', 'tsconfig.jsonc').some((s) => s.name === 'strict'),
  ).toBe(true);
});

it('shows boolean definitions as booleans', () => {
  expect(scan('{"$defs":{"Never":false}}').find((s) => s.name === 'Never')?.signature).toBe(
    '"Never": false',
  );
});

it('indexes escaped package script keys by their JSON names at the source offsets', () => {
  const content = '{\n  "scr\\u0069pts": { "build\\u003aprod": "tsc" }\n}';
  const { symbols } = parseSymbols({ file: 'package.json', content, lang: 'json' });
  expect(symbols.find((symbol) => symbol.kind === 'function')).toMatchObject({
    name: 'build:prod',
    line: 2,
    col: content.split('\n')[1]?.indexOf('"build'),
  });
});
