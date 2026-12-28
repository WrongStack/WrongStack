import { describe, expect, it } from 'vitest';
import { parseSymbols } from '../src/yaml-parser.js';

const names = (content: string) =>
  parseSymbols({ file: 'x.yaml', content, lang: 'yaml' }).symbols.map((symbol) => symbol.name);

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
