import { expect, it } from 'vitest';
import { parseSymbols } from '../src/json-parser.js';

it('indexes escaped package script keys by their JSON names at the source offsets', () => {
  const content = '{\n  "scr\\u0069pts": { "build\\u003aprod": "tsc" }\n}';
  const { symbols } = parseSymbols({ file: 'package.json', content, lang: 'json' });
  expect(symbols.find((symbol) => symbol.kind === 'function')).toMatchObject({
    name: 'build:prod',
    line: 2,
    col: content.split('\n')[1]?.indexOf('"build'),
  });
});
