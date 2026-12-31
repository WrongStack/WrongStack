import { expect, it } from 'vitest';

import { yarnNodes } from '../../src/adapters/js-relationships.js';

import {
  parseBunLockVersions,
  parseNpmLockVersions,
  parseYarnLockVersions,
} from '../../src/adapters/npm-lockfile-parse.js';

import {
  stripSlashComments,
  stripXmlComments,
  xmlTagValue,
} from '../../src/adapters/parse-utils.js';

import { parsePipfileLock, parsePoetryLock } from '../../src/adapters/python-lockfile-parse.js';

import { pnpmNodes, tomlNodes } from '../../src/adapters/relationships.js';

it('read npm locks with a UTF-8 BOM (F4289)', () => {
  const read = (x: string) => parseNpmLockVersions(x).installed.get('node_modules/a');
  for (const [input, expected] of [
    ['{"packages":{"node_modules/a":{"version":"1.0.0"}}}', '1.0.0'],
    ['\uFEFF{"packages":{"node_modules/a":{"version":"1.0.0"}}}', '1.0.0'],
    [' {"packages":{"node_modules/a":{"version":"1.0.0"}}}', '1.0.0'],
    ['\n{"packages":{"node_modules/a":{"version":"1.0.0"}}}', '1.0.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('separate alias target digits from the locked release (F4290)', () => {
  const read = (x: string) => parseNpmLockVersions(x).versions.get('alias')?.[0];
  for (const [input, expected] of [
    ['{"dependencies":{"alias":{"version":"npm:typescript@1.2.3"}}}', '1.2.3'],
    ['{"dependencies":{"alias":{"version":"npm:lib2@1.2.3"}}}', '1.2.3'],
    ['{"dependencies":{"alias":{"version":"npm:@scope2/lib@1.2.3"}}}', '1.2.3'],
    ['{"dependencies":{"alias":{"version":"npm:@scope/lib@1.2.3"}}}', '1.2.3'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('skip non-string package versions (F4291)', () => {
  const read = (x: string) => parseNpmLockVersions(x).installed.has('node_modules/a');
  for (const [input, expected] of [
    ['{"packages":{"node_modules/a":{"version":"1.2.3"}}}', true],
    ['{"packages":{"node_modules/a":{"version":123}}}', false],
    ['{"packages":{"node_modules/a":{"version":true}}}', false],
    ['{"packages":{"node_modules/a":{"version":{}}}}', false],
    ['{"packages":{"node_modules/a":{"version":null}}}', false],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('match node_modules as a whole install path segment (F4292)', () => {
  const read = (x: string) => parseNpmLockVersions(x).installed.size;
  for (const [input, expected] of [
    ['{"packages":{"node_modules/a":{"version":"1"}}}', 1],
    ['{"packages":{"not_node_modules/a":{"version":"1"}}}', 0],
    ['{"packages":{"workspace/node_modules/a":{"version":"1"}}}', 1],
    ['{"packages":{"packages/test_node_modules/b":{"version":"1"}}}', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep URL and git locators out of legacy release versions (F4293)', () => {
  const read = (x: string) => parseNpmLockVersions(x).versions.has('a');
  for (const [input, expected] of [
    ['{"dependencies":{"a":{"version":"1.2.3"}}}', true],
    ['{"dependencies":{"a":{"version":"https://example.test/a-1.0.tgz"}}}', false],
    ['{"dependencies":{"a":{"version":"git+https://example.test/a#123"}}}', false],
    ['{"dependencies":{"a":{"version":"file:a1"}}}', false],
    ['{"dependencies":{"a":{"version":"v1.2.3"}}}', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read BOM-prefixed Bun locks (F4294)', () => {
  const read = (x: string) => parseBunLockVersions(x).installed.get('a')?.version;
  for (const [input, expected] of [
    ['{"packages":{"a":["a@1.2.3"],},}', '1.2.3'],
    ['\uFEFF{"packages":{"a":["a@1.2.3"],},}', '1.2.3'],
    [' {"packages":{"a":["a@1.2.3"],},}', '1.2.3'],
    ['\n{"packages":{"a":["a@1.2.3"],},}', '1.2.3'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read the first descriptor after a UTF-8 BOM (F4295)', () => {
  const read = (x: string) => parseYarnLockVersions(x).specs.get('a@^1');
  for (const [input, expected] of [
    ['"a@^1":\n  version "1.2.3"', '1.2.3'],
    ['\uFEFF"a@^1":\n  version "1.2.3"', '1.2.3'],
    ['# header\n"a@^1":\n  version "1.2.3"', '1.2.3'],
    ['\n"a@^1":\n  version "1.2.3"', '1.2.3'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('preserve good pins after a malformed entry (F4296)', () => {
  const read = (x: string) => parsePipfileLock(x).get('good');
  for (const [input, expected] of [
    ['{"default":{"bad":{},"good":{"version":"==2"}}}', '2'],
    ['{"default":{"bad":null,"good":{"version":"==2"}}}', '2'],
    ['{"default":{"bad":{"version":42},"good":{"version":"==2"}}}', '2'],
    ['{"default":{"bad":{"version":"==1"},"good":{"version":"==2"}}}', '2'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('exclude ranges and empty pins from resolved versions (F4297)', () => {
  const read = (x: string) => parsePipfileLock(x).has('a');
  for (const [input, expected] of [
    ['{"default":{"a":{"version":"==1.0"}}}', true],
    ['{"default":{"a":{"version":"==1.*"}}}', false],
    ['{"default":{"a":{"version":"=="}}}', false],
    ['{"default":{"a":{"version":">=1"}}}', false],
    ['{"default":{"a":{"version":"==2.1rc1"}}}', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('parse the whole strict equality operator (F4298)', () => {
  const read = (x: string) => parsePipfileLock(x).get('a');
  for (const [input, expected] of [
    ['{"default":{"a":{"version":"==1.0"}}}', '1.0'],
    ['{"default":{"a":{"version":"===1.0"}}}', '1.0'],
    ['{"default":{"a":{"version":"== 1.0"}}}', '1.0'],
    ['{"default":{"a":{"version":" ==1.0 "}}}', '1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('accept UTF-8 BOM before Pipfile JSON (F4299)', () => {
  const read = (x: string) => parsePipfileLock(x).get('a');
  for (const [input, expected] of [
    ['{"default":{"a":{"version":"==1"}}}', '1'],
    ['\uFEFF{"default":{"a":{"version":"==1"}}}', '1'],
    [' {"default":{"a":{"version":"==1"}}}', '1'],
    ['\n{"default":{"a":{"version":"==1"}}}', '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read literal-quoted package fields (F4300)', () => {
  const read = (x: string) => parsePoetryLock(x).get('a');
  for (const [input, expected] of [
    ['[[package]]\nname = "a"\nversion = "1"', '1'],
    ["[[package]]\nname = 'a'\nversion = '1'", '1'],
    ['[[package]]\nname = "a"\nversion = \'1\'', '1'],
    ['[[package]]\nname = \'a\'\nversion = "1"', '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('resolve package metadata independent of field order (F4301)', () => {
  const read = (x: string) => parsePoetryLock(x).get('a');
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"', '1'],
    ['[[package]]\nversion="1"\nname="a"', '1'],
    ['[[package]]\nversion="1"\noptional=true\nname="a"', '1'],
    ['[[package]]\nname="a"\noptional=true\nversion="1"', '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('ignore names and versions in unrelated TOML sections (F4302)', () => {
  const read = (x: string) => parsePoetryLock(x).size;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"', 1],
    ['[metadata]\nname="a"\nversion="1"', 0],
    ['[package.dependencies]\nname="a"\nversion="1"', 0],
    ['[[package]] # row\nname="a"\nversion="1"', 1],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep snapshot edges across top-level comments (F4303)', () => {
  const read = (x: string) => pnpmNodes(x)[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['snapshots:\n  a@1.0.0:\n\n    dependencies:\n      b: 2.0.0', 'b'],
    ['snapshots:\n  a@1.0.0:\n# note\n    dependencies:\n      b: 2.0.0', 'b'],
    ['snapshots:\n  a@1.0.0:\n\n\n    dependencies:\n      b: 2.0.0', 'b'],
    ['snapshots:\n  a@1.0.0:\n  # note\n    dependencies:\n      b: 2.0.0', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('accept indentation of lock package fields (F4304)', () => {
  const read = (x: string) => tomlNodes(x, false)[0]?.name;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"', 'a'],
    ['[[package]]\n  name="a"\n  version="1"', 'a'],
    ['[[package]]\n\tname="a"\n\tversion="1"', 'a'],
    ['[[package]]\n name="a"\n version="1"', 'a'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read literal strings in lock package records (F4305)', () => {
  const read = (x: string) => tomlNodes(x, true)[0]?.version;
  for (const [input, expected] of [
    ['[[package]]\nname = "a"\nversion = "1"', '1'],
    ["[[package]]\nname = 'a'\nversion = '1'", '1'],
    ['[[package]]\nname = "a"\nversion = \'1\'', '1'],
    ['[[package]]\nname = \'a\'\nversion = "1"', '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('skip Cargo dependency list comments (F4306)', () => {
  const read = (x: string) =>
    tomlNodes(x, false)[0]
      ?.children.map((c) => c.name)
      .join(',');
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\n\n"b 2.0.0",\n]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\n# "ignored"\n"b 2.0.0",\n]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\n# comment\n"b 2.0.0",\n]', 'b'],
    ['[[package]]\nname="a"\nversion="1"\ndependencies=[\n # "zzz 3.0"\n"b 2.0.0",\n]', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read indented Poetry dependencies under a commented table (F4307)', () => {
  const read = (x: string) => tomlNodes(x, true)[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['[[package]]\nname="a"\nversion="1"\n[package.dependencies]\nb = "^2"', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n[package.dependencies] # note\nb = "^2"', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n[package.dependencies]\n  b = "^2"', 'b'],
    ['[[package]]\nname="a"\nversion="1"\n[package.dependencies]\n\tb = "^2"', 'b'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('end single-line comments at carriage returns (F4308)', () => {
  const read = (x: string) => stripSlashComments(x).includes('live');
  for (const [input, expected] of [
    ['// hidden\nlive', true],
    ['// hidden\rlive', true],
    ['// hidden\r\nlive', true],
    ['// hidden\n\nlive', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('preserve comment-like literals in CDATA (F4309)', () => {
  const read = (x: string) => stripXmlComments(x);
  for (const [input, expected] of [
    ['<!--remove--><![CDATA[ok]]>', '<![CDATA[ok]]>'],
    ['<!--remove--><![CDATA[<!-- data -->]]>', '<![CDATA[<!-- data -->]]>'],
    ['<!--remove--><![CDATA[a<!-- b -->c]]>', '<![CDATA[a<!-- b -->c]]>'],
    ['<!--remove--><![CDATA[1<2]]>', '<![CDATA[1<2]]>'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read tags with legal whitespace before the closing bracket (F4310)', () => {
  const read = (x: string) => xmlTagValue(x, 'version');
  for (const [input, expected] of [
    ['<version>1</version>', '1'],
    ['<version>1</version >', '1'],
    ['<version>1</version\n>', '1'],
    ['<version>1</version\t>', '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('ignore commented-out XML text in scalar values (F4311)', () => {
  const read = (x: string) => xmlTagValue(x, 'version');
  for (const [input, expected] of [
    ['<version>1.2</version>', '1.2'],
    ['<version>1<!--x-->.2</version>', '1.2'],
    ['<version>1<!-->-->.2</version>', '1.2'],
    ['<version>1<!--note-->.2</version>', '1.2'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('preserve scoped dependency edges with space-containing ranges (F4312)', () => {
  const read = (x: string) =>
    yarnNodes(
      x,
      new Map([
        ['a@1', '1'],
        ['@s/b@^1', '1'],
        ['@s/b@>=1 <2', '1'],
        ['@s/b@1 || 2', '1'],
        ['@s/b@1', '1'],
      ]),
    )[0]?.children[0]?.name;
  for (const [input, expected] of [
    ['a@1:\n  version "1"\n  dependencies:\n    "@s/b" "1"', '@s/b'],
    ['a@1:\n  version "1"\n  dependencies:\n    "@s/b" ">=1 <2"', '@s/b'],
    ['a@1:\n  version "1"\n  dependencies:\n    "@s/b" "1 || 2"', '@s/b'],
    ['a@1:\n  version "1"\n  dependencies:\n    "@s/b" "^1"', '@s/b'],
  ] as const)
    expect(read(input)).toBe(expected);
});
