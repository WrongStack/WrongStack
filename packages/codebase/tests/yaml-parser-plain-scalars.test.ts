import { describe, expect, it } from 'vitest';
import { parseSymbols } from '../src/yaml-parser.js';

const names = (content: string) =>
  parseSymbols({ file: 'x.yaml', content, lang: 'yaml' }).symbols.map((symbol) => symbol.name);

describe('YAML mapping keys and scalar boundaries', () => {
  it.each([
    ['"full name": 3', ['full name']],
    ["'it''s': ok", ["it's"]],
    ['build task: true', ['build task']],
    ['"---": ok', ['---']],
    ['key: 1 # &ghost *fake', ['key']],
    ['x: "a &ghost *fake"', ['x']],
    ['x: &base.v1 1\ny: *base.v1', ['base.v1', 'base.v1', 'x', 'y']],
    ['run: &script |\n  fake: 1\nnext: 1', ['script', 'run', 'next']],
    ['|\n  fake: 1\n', []],
  ] as const)('extracts names from %s', (source, expected) => {
    expect(names(source).sort()).toEqual([...expected].sort());
  });

  it.each(['1 # note', '0x2a'])('recognizes the scalar %s', (value) => {
    expect(
      parseSymbols({ file: 'x.yaml', lang: 'yaml', content: 'key: ' + value }).symbols[0]?.kind,
    ).toBe('literal');
  });

  it('counts CR line breaks', () => {
    expect(
      parseSymbols({ file: 'x.yaml', lang: 'yaml', content: 'a: 1\rb: 2' }).symbols[1],
    ).toMatchObject({ line: 2, col: 0 });
  });
});

describe('a colon that is not followed by a space', () => {
  it('does not make a key out of a list value', () => {
    expect(names('urls:\n  - https://example.com\nports:\n  - 8080:80\n')).toEqual([
      'urls',
      'ports',
    ]);
  });

  it('belongs to the key it stands in', () => {
    expect(names('tasks:\n  build:prod:\n    cmd: x\n  test:unit: y\n')).toEqual([
      'tasks',
      'build:prod',
      'cmd',
      'test:unit',
    ]);
  });

  it('is part of a list item key and of a block scalar key', () => {
    expect(names('- a:b: 1\n')).toEqual(['a:b']);
    expect(names('run:all: |\n  text: x\n')).toEqual(['run:all']);
  });

  it('still separates a quoted key', () => {
    expect(names('"a":1\n')).toEqual(['a']);
  });
});
