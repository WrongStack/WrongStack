import { expect, it } from 'vitest';

import { yarnNodes } from '../../src/adapters/js-relationships.js';

import { stripSlashComments } from '../../src/adapters/parse-utils.js';

import { parsePoetryLock } from '../../src/adapters/python-lockfile-parse.js';

import { tomlNodes } from '../../src/adapters/relationships.js';

it('keep uv sources declared before package versions (F4313)', () => {
  const read = (x: string) =>
    (() => {
      const sources = new Map<string, import('../../src/types.js').SourceType>();
      parsePoetryLock(x, sources);
      return sources.get('a');
    })();
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\nsource = { git = "repo" }', 'git'],
    ['[[package]]\nsource = { git = "repo" }\nname="a"\nversion="1"', 'git'],
    ['[[package]]\nname="a"\nsource = { git = "repo" }\nversion="1"', 'git'],
    ['[[package]]\nversion="1"\nname="a"\nsource = { git = "repo" }', 'git'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read source type from annotated Poetry source tables (F4314)', () => {
  const read = (x: string) =>
    (() => {
      const sources = new Map<string, import('../../src/types.js').SourceType>();
      parsePoetryLock(x, sources);
      return sources.get('a');
    })();
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\n[package.source]\ntype="git"', 'git'],
    ['[[package]]\nname="a"\nversion="1"\n[package.source] # source\ntype="git"', 'git'],
    ['[[package]]\nname="a"\nversion="1"\n[package.source]\ntype=\'git\'', 'git'],
    ['[[package]]\nname="a"\nversion="1"\n[package.source]\n type = "git"', 'git'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('preserve the first parent node after a BOM (F4315)', () => {
  const read = (x: string) => yarnNodes(x, new Map([['a@1', '1']]))[0]?.name;
  for (const [input, expected] of [
    ['a@1:\n  version "1"', 'a'],
    ['\uFEFFa@1:\n  version "1"', 'a'],
    ['# header\na@1:\n  version "1"', 'a'],
    ['\na@1:\n  version "1"', 'a'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('exclude nested tables from package dependency lists (F4316)', () => {
  const read = (x: string) => tomlNodes(x, true)[0]?.children.length;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[{name="b"}]', 1],
    ['[[package]]\nname="a"\nversion="1"\n[package.metadata]\ndependencies=[{name="b"}]', 0],
    ['[[package]]\nname="a"\nversion="1"\n[metadata]\ndependencies=[{name="b"}]', 0],
    [
      '[[package]]\nname="a"\nversion="1"\n[package.optional-dependencies]\ndependencies=[{name="b"}]',
      0,
    ],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep uv dependency edges when strings use literal quotes (F4317)', () => {
  const read = (x: string) => tomlNodes(x, true)[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[{name="b",version="2"}]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[{name=\'b\',version=\'2\'}]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[{name="b",version=\'2\'}]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[{name=\'b\',version="2"}]', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read Cargo dependency names from literal strings (F4318)', () => {
  const read = (x: string) => tomlNodes(x, false)[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\ndependencies=["b"]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\'b\']', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\'b 2.0.0\']', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=["b 2.0.0"]', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep indentation on dependency arrays independent of metadata (F4319)', () => {
  const read = (x: string) => tomlNodes(x, false)[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\ndependencies=["b"]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n  dependencies=["b"]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n\tdependencies=["b"]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n dependencies=["b"]', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('recover after CR-delimited unterminated strings (F4320)', () => {
  const read = (x: string) => !stripSlashComments(x).includes('hidden');
  for (const [input, expected] of [
    ["'unclosed\n// hidden", true],
    ["'unclosed\r// hidden", true],
    ["'unclosed\r\n// hidden", true],
    ["'unclosed\n\n// hidden", true],
  ] as const)
    expect(read(input)).toBe(expected);
});
