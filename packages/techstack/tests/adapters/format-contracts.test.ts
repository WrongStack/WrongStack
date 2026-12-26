import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cppAdapter } from '../../src/adapters/cpp.js';
import { dotNetAdapter } from '../../src/adapters/dotnet.js';
import { elixirAdapter } from '../../src/adapters/elixir.js';
import { gradleAdapter } from '../../src/adapters/gradle.js';
import type { EcosystemAdapter } from '../../src/adapters/interface.js';
import { npmAdapter } from '../../src/adapters/npm.js';
import { loadPnpmLockParse, parseYarnLockVersions } from '../../src/adapters/npm-lockfile-parse.js';
import { stripSlashComments, xmlTagValue } from '../../src/adapters/parse-utils.js';
import { pythonAdapter } from '../../src/adapters/python.js';
import { rubyAdapter } from '../../src/adapters/ruby.js';
import { rustAdapter } from '../../src/adapters/rust.js';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'techstack format-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
function inventory(adapter: EcosystemAdapter, manifests: string[], lockfiles: string[] = []) {
  return adapter.inventory(
    {
      id: 'root',
      ecosystem: adapter.ecosystem,
      confidence: 1,
      coverage: 'full',
      relativeRoot: '.',
      manifests,
      lockfiles,
    },
    { projectRoot: root },
  );
}
it('reads Conan recipe scopes without executing Python', async () => {
  writeFileSync(
    join(root, 'conanfile.py'),
    `class Demo:
    requires = ('one/1.0', 'two/2.0')
    tool_requires = ['tool/3.0']
    test_requires = 'tester/4.0'
    build_requires = dynamic()
    def requirements(self):
        self.requires('other/2.3')
    requires = 'unfinished`,
  );
  const deps = await inventory(cppAdapter, ['conanfile.py']);
  expect(deps.map((d) => d.name)).toEqual(
    expect.arrayContaining(['one', 'two', 'tool', 'tester', 'other']),
  );
  expect(deps.find((d) => d.name === 'tool')?.scope).toBe('build');
});
it('reads central NuGet versions and XML entities without treating declarations as locks', async () => {
  writeFileSync(
    join(root, 'Directory.Packages.props'),
    '<Project><PackageVersion Include="Lib"><Version>[1.0.0,2.0.0)</Version></PackageVersion><PackageVersion Include="Other" Version="2.0.0"/></Project>',
  );
  writeFileSync(
    join(root, 'App.fsproj'),
    '<Project><PackageReference Include="lib"/><PackageReference Include="Other"/></Project>',
  );
  const deps = await inventory(dotNetAdapter, ['App.fsproj']);
  expect(deps.map((d) => d.requested)).toEqual(['[1.0.0,2.0.0)', '2.0.0']);
  expect(deps[0]?.locked).toBeUndefined();
  expect(xmlTagValue('<V>&amp;&#65;&#x42;&#99999999;</V>', 'V')).toBe('&AB&#99999999;');
  expect(
    await dotNetAdapter.inventory(
      {
        id: 'root',
        ecosystem: 'dotnet',
        confidence: 1,
        coverage: 'full',
        relativeRoot: 'missing',
        manifests: [],
        lockfiles: [],
      },
      { projectRoot: root },
    ),
  ).toEqual([]);
});
it('resolves multiline Gradle catalog bundles and map notation', async () => {
  mkdirSync(join(root, 'gradle'));
  writeFileSync(
    join(root, 'gradle', 'libs.versions.toml'),
    '[libraries]\nfoo = "group:foo:1.0.0"\nbar = "group:bar:2.0.0"\n[bundles]\nall = [\n "foo", "bar"\n]\none = ["bar"]',
  );
  writeFileSync(
    join(root, 'build.gradle'),
    `dependencies { implementation(libs.bundles.all)\n implementation group: 'other', name: 'lib', version: '2.+' }`,
  );
  const deps = await inventory(gradleAdapter, ['build.gradle']);
  expect(deps.map((d) => d.name)).toEqual(
    expect.arrayContaining(['group:foo', 'group:bar', 'other:lib']),
  );
  expect(stripSlashComments('"x\\"y" /* skip */ done /* unfinished')).toContain('done');
});
it('preserves Python dependencies around nested group references and invalid Pipfile values', async () => {
  writeFileSync(
    join(root, 'pyproject.toml'),
    '[dependency-groups]\ndev = [{include-group = "lint"}, "pytest"]\nbroken = [{name="x"}',
  );
  writeFileSync(join(root, 'Pipfile'), '[packages]\nbad = false\ngood = "*"');
  const deps = await inventory(pythonAdapter, ['pyproject.toml', 'Pipfile']);
  expect(deps.map((d) => d.name)).toEqual(expect.arrayContaining(['pytest', 'good']));
  expect(deps.some((d) => d.name === 'bad')).toBe(false);
});
it('keeps Cargo dotted workspace declarations when selection is ambiguous', async () => {
  writeFileSync(
    join(root, 'Cargo.toml'),
    '[workspace]\n[workspace.dependencies]\nfoo="1"\n[dependencies]\nfoo.workspace=true\nbar="^bad"',
  );
  writeFileSync(
    join(root, 'Cargo.lock'),
    '[[package]]\nname="bar"\nversion="1.0.0"\n[[package]]\nname="bar"\nversion="2.0.0"',
  );
  const deps = await inventory(rustAdapter, ['Cargo.toml'], ['Cargo.lock']);
  expect(deps.map((d) => d.name)).toEqual(expect.arrayContaining(['foo', 'bar']));
});
it('preserves distinct Yarn instances and reuses only the pnpm project document', async () => {
  expect(
    parseYarnLockVersions('a@^1:\n  version "1.0.0"\na@^2:\n  version "2.0.0"').versions.get('a'),
  ).toEqual(['1.0.0', '2.0.0']);
  const file = join(root, 'pnpm-lock.yaml');
  expect(await loadPnpmLockParse(file)).toBeUndefined();
  expect(await loadPnpmLockParse(root)).toBeUndefined();
  writeFileSync(
    file,
    'importers:\n  env:\n---\nimporters:\n  invalid\n  .:\n    dependencies:\n      a: 2.0.0\n',
  );
  const result = await loadPnpmLockParse(file);
  expect(result?.importers.has('env')).toBe(false);
  expect(result?.importers.get('.')?.get('a')).toBe('2.0.0');
  expect(await loadPnpmLockParse(file)).toBe(result);
  const legacy = join(root, 'legacy.yaml');
  writeFileSync(legacy, 'dependencies:\n  b: 3.0.0\n');
  expect((await loadPnpmLockParse(legacy))?.importers.get('.')?.get('b')).toBe('3.0.0');
});
it('retains declarations if a discovered lockfile disappears', async () => {
  writeFileSync(join(root, 'mix.exs'), 'defp deps do\n [{:plug, "~> 1.0"}]\nend');
  writeFileSync(join(root, 'Gemfile'), "gem 'rails'");
  expect((await inventory(elixirAdapter, ['mix.exs'], ['mix.lock']))[0]?.locked).toBeUndefined();
  expect((await inventory(rubyAdapter, ['Gemfile'], ['Gemfile.lock']))[0]?.name).toBe('rails');
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies: { lib: '^1' } }));
  for (const file of ['package-lock.json', 'yarn.lock']) {
    mkdirSync(join(root, file));
    expect((await inventory(npmAdapter, ['package.json'], [file]))[0]?.name).toBe('lib');
    rmSync(join(root, file), { recursive: true });
  }
});

it('tolerates manifests removed during discovery and unreadable Python lock data', async () => {
  mkdirSync(join(root, 'Pipfile.lock'));
  expect(await inventory(pythonAdapter, ['pyproject.toml', 'requirements.txt', 'Pipfile'])).toEqual(
    [],
  );
});
