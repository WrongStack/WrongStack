import { expect, it } from 'vitest';

import { parseDeclaredDependencies } from '../src/manifest-deps.js';

it('read literal Cargo string constraints (F4321)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').get('serde')?.range;
  for (const [input, expected] of [
    ['[dependencies]\nserde="1.0"', '1.0'],
    ["[dependencies]\nserde='1.0'", '1.0'],
    ["[dependencies]\nserde = '1.0' # pin", '1.0'],
    ['[dependencies]\nserde = "1.0"', '1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read literal version fields in Cargo inline tables (F4322)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').get('serde')?.range;
  for (const [input, expected] of [
    ['[dependencies]\nserde={version="1.0"}', '1.0'],
    ["[dependencies]\nserde={version='1.0'}", '1.0'],
    ["[dependencies]\nserde={optional=true,version='1.0'}", '1.0'],
    ['[dependencies]\nserde = { version = "1.0" }', '1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('honor quoted Cargo package keys (F4323)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').get('serde')?.range;
  for (const [input, expected] of [
    ['[dependencies]\nserde="1.0"', '1.0'],
    ['[dependencies]\n\'serde\'="1.0"', '1.0'],
    ['[dependencies]\n"serde"="1.0"', '1.0'],
    ['[dependencies]\n"serde"={version="1.0"}', '1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('leave the dependency section at array-of-table headers (F4324)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').size;
  for (const [input, expected] of [
    ['[dependencies]\nserde="1.0"\n[package]\nname="app"', 1],
    ['[dependencies]\nserde="1.0"\n[[bin]]\nname="app"', 1],
    ['[dependencies]\nserde="1.0"\n[[example]]\nname="app"', 1],
    ['[dependencies]\nserde="1.0"\n[[test]]\nname="app"', 1],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('handle TOML whitespace in dependency headers (F4325)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').get('serde')?.range;
  for (const [input, expected] of [
    ['[dependencies]\nserde="1.0"', '1.0'],
    ['[ dependencies ]\nserde="1.0"', '1.0'],
    ['[workspace . dependencies]\nserde="1.0"', '1.0'],
    ['[dev-dependencies]\nserde="1.0"', '1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('ignore version-like text inside feature strings (F4326)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Cargo.toml').size;
  for (const [input, expected] of [
    ['[dependencies]\nserde={features=["derive"]}', 0],
    ['[dependencies]\nserde={features=[\'version="fake"\']}', 0],
    ['[dependencies]\nserde={git="https://example.test/a"}', 0],
    ['[dependencies]\nserde={path="x"}', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('remove module path quotes from require entries (F4327)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'go.mod').get('example.com/a')?.range;
  for (const [input, expected] of [
    ['require example.com/a v1.2.3', 'v1.2.3'],
    ['require "example.com/a" v1.2.3', 'v1.2.3'],
    ['require (\n"example.com/a" v1.2.3\n)', 'v1.2.3'],
    ['require (\nexample.com/a v1.2.3\n)', 'v1.2.3'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('remove quoted version delimiters (F4328)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'go.mod').get('example.com/a')?.range;
  for (const [input, expected] of [
    ['require example.com/a v1.2.3', 'v1.2.3'],
    ['require example.com/a "v1.2.3"', 'v1.2.3'],
    ['require (\nexample.com/a "v1.2.3"\n)', 'v1.2.3'],
    ['require (\nexample.com/a v1.2.3\n)', 'v1.2.3'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read TOML literal strings in Python dependency arrays (F4329)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pyproject.toml').get('foo')?.range;
  for (const [input, expected] of [
    ['[project]\ndependencies = ["foo>=1"]', '>=1'],
    ["[project]\ndependencies = ['foo>=1']", '>=1'],
    ["[project]\ndependencies = [\n'foo>=1',\n]", '>=1'],
    ['[project]\ndependencies = ["foo>=1",]', '>=1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('keep multiple packages on one line in multiline arrays (F4330)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pyproject.toml').get('foo')?.range;
  for (const [input, expected] of [
    ['[project]\ndependencies = [\n"foo>=1",\n]', '>=1'],
    ['[project]\ndependencies = [\n"bar","foo>=1",\n]', '>=1'],
    ['[project]\ndependencies = [\n"foo>=1", "bar"\n]', '>=1'],
    ['[project]\ndependencies = ["bar","foo>=1"]', '>=1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read dependencies sharing an opening or closing bracket (F4331)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pyproject.toml').get('foo')?.range;
  for (const [input, expected] of [
    ['[project]\ndependencies = ["foo>=1"]', '>=1'],
    ['[project]\ndependencies = ["foo>=1",\n"bar"\n]', '>=1'],
    ['[project]\ndependencies = [\n"bar",\n"foo>=1"]', '>=1'],
    ['[project]\ndependencies = [\n"foo>=1"\n]', '>=1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('decode escaped marker quotes without creating phantom packages (F4332)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pyproject.toml').get('foo')?.range;
  for (const [input, expected] of [
    ['[project]\ndependencies=["foo; os_name == \'nt\'"]', "; os_name == 'nt'"],
    ['[project]\ndependencies=["foo; os_name == \\"nt\\""]', '; os_name == "nt"'],
    ['[project]\ndependencies=[\'foo; os_name == "nt"\']', '; os_name == "nt"'],
    ['[project]\ndependencies=[\n"foo; os_name == \\"nt\\""\n]', '; os_name == "nt"'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('join continued constraints before extracting a pip range (F4333)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'requirements.txt').get('foo')?.range;
  for (const [input, expected] of [
    ['foo>=1,<2', '>=1,<2'],
    ['foo>=1,\\\n<2', '>=1,<2'],
    ['foo>=1,\\\r\n<2', '>=1,<2'],
    ['foo>=1,<2 # note', '>=1,<2'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('never continue a comment line that ends in a backslash', () => {
  const read = (x: string) => [...parseDeclaredDependencies(x, 'requirements.txt').keys()];
  expect(read('# note \\\nfoo==1')).toEqual(['foo']);
  expect(read('  # note \\\r\nfoo==1')).toEqual(['foo']);
  // As in pip, the comment also ends a continuation in progress.
  expect(read('foo==1 \\\n# note \\\nbar==2')).toEqual(['foo', 'bar']);
});

it('separate per-requirement hash options from the version (F4334)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'requirements.txt').get('foo')?.range;
  for (const [input, expected] of [
    ['foo==1', '==1'],
    ['foo==1 --hash=sha256:abc', '==1'],
    ['foo==1 --hash=sha256:abc --hash=sha256:bcd', '==1'],
    ['foo==1 # note', '==1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('retain named editable VCS dependencies (F4335)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'requirements.txt').has('foo');
  for (const [input, expected] of [
    ['git+https://example.test/src#egg=foo', true],
    ['-e git+https://example.test/src#egg=foo', true],
    ['--editable git+https://example.test/src#egg=foo', true],
    ['--editable=git+https://example.test/src#egg=foo', true],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('exclude Composer platform constraints from package changes (F4336)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'composer.json').size;
  for (const [input, expected] of [
    ['{"require":{"php":"*","vendor/pkg":"1"}}', 1],
    ['{"require":{"lib-icu":"*","vendor/pkg":"1"}}', 1],
    ['{"require":{"composer-runtime-api":"*","vendor/pkg":"1"}}', 1],
    ['{"require":{"php-64bit":"*","vendor/pkg":"1"}}', 1],
    ['{"require":{"composer":"*","vendor/pkg":"1"}}', 1],
    ['{"require":{"composer-plugin-api":"*","vendor/pkg":"1"}}', 1],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('reject array entries as require names (F4337)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'composer.json').size;
  for (const [input, expected] of [
    ['{"require":{}}', 0],
    ['{"require":["1"]}', 0],
    ['{"require":["x","y"]}', 0],
    ['{"require":null}', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('reject array entries as dependencies names (F4338)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'package.json').size;
  for (const [input, expected] of [
    ['{"dependencies":{}}', 0],
    ['{"dependencies":["1"]}', 0],
    ['{"dependencies":["x","y"]}', 0],
    ['{"dependencies":null}', 0],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read declarations with parenthesized arguments (F4339)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'Gemfile').get('rails')?.range;
  for (const [input, expected] of [
    ["gem 'rails', '1'", '1'],
    ["gem('rails', '1')", '1'],
    ['gem("rails","1")', '1'],
    ["gem 'rails', '1', group: :test", '1'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('strip whitespace outside quoted package ranges (F4340)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pubspec.yaml').get('http')?.range;
  for (const [input, expected] of [
    ['dependencies:\n  http: ^1.0', '^1.0'],
    ['dependencies:\n  http: "^1.0"', '^1.0'],
    ["dependencies:\n  http: '^1.0' # pin", '^1.0'],
    ['dependencies:\n  http:  "^1.0"  ', '^1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('recognize quoted YAML package keys (F4341)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pubspec.yaml').get('http')?.range;
  for (const [input, expected] of [
    ['dependencies:\n  http: ^1.0', '^1.0'],
    ['dependencies:\n  "http": ^1.0', '^1.0'],
    ["dependencies:\n  'http': ^1.0", '^1.0'],
    ['dependencies:\n  http: ^1.0', '^1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});

it('read quoted YAML dependency section names (F4342)', () => {
  const read = (x: string) => parseDeclaredDependencies(x, 'pubspec.yaml').get('http')?.range;
  for (const [input, expected] of [
    ['dependencies:\n  http: ^1.0', '^1.0'],
    ['"dependencies":\n  http: ^1.0', '^1.0'],
    ["'dev_dependencies':\n  http: ^1.0", '^1.0'],
    ['dev_dependencies:\n  http: ^1.0', '^1.0'],
  ] as const)
    expect(read(input)).toBe(expected);
});
