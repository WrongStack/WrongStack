import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CppAdapter } from '../../src/adapters/cpp.js';
import { DotNetAdapter } from '../../src/adapters/dotnet.js';
import { ElixirAdapter } from '../../src/adapters/elixir.js';
import { MavenAdapter } from '../../src/adapters/maven.js';
import { RubyAdapter } from '../../src/adapters/ruby.js';
import { workspaceId } from '../../src/discovery/index.js';
import { parsePurlEcosystem } from '../../src/registry/purl.js';
import type { Workspace } from '../../src/types.js';

function mkWorkspace(
  ecosystem: Workspace['ecosystem'],
  files: Record<string, string>,
  manifestFilter?: (f: string) => boolean,
): { dir: string; ws: Workspace } {
  const dir = join(
    tmpdir(),
    `ts-${ecosystem}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  // Adapters that read from workspace.manifests directly (dart/php/ruby/cpp/elixir/maven)
  // expect absolute paths. Adapters that resolve via workspaceRoot + join (rust/npm/go/python)
  // also work with absolute paths since join(root, abs) is abs on POSIX/Windows resolve.
  const allFiles = Object.keys(files);
  const manifests = manifestFilter
    ? allFiles.filter(manifestFilter)
    : allFiles.filter((f) => !f.includes('.lock') && !f.includes('project.assets'));
  const lockfiles = allFiles.filter((f) => f.includes('.lock') || f.includes('project.assets'));
  return {
    dir,
    ws: {
      id: workspaceId('', ecosystem),
      relativeRoot: dir,
      ecosystem,
      manifests: manifests.map((f) => join(dir, f)),
      lockfiles: lockfiles.map((f) => join(dir, f)),
      confidence: 0.9,
      coverage: 'full',
    },
  };
}

function withCleanup<T>(fn: (dir: string) => Promise<T>, dir: string): Promise<T> {
  return fn(dir).finally(() => rmSync(dir, { recursive: true, force: true }));
}

// ── Dart adapter ──────────────────────────────────────────────────────

describe('RubyAdapter', () => {
  const GEMFILE = [
    "source 'https://rubygems.org'",
    "gem 'rails', '7.1.0'",
    "gem 'puma'",
    "gem 'redis', '~> 5.0'",
  ].join('\n');
  const GEMFILE_LOCK = [
    'GEM',
    '  remote: https://rubygems.org/',
    '  specs:',
    '    puma (6.4.2)',
    '    redis (5.2.0)',
    '    rails (7.1.0)',
  ].join('\n');

  it('extracts gems from Gemfile', async () => {
    const { dir, ws } = mkWorkspace('ruby', { Gemfile: GEMFILE });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('puma');
      expect(names).toContain('redis');
      expect(names).toContain('rails');
      expect(deps.find((d) => d.name === 'rails')?.requested).toBe('7.1.0');
    }, dir);
  });

  it('reads locked versions from Gemfile.lock', async () => {
    const { dir, ws } = mkWorkspace('ruby', { Gemfile: GEMFILE, 'Gemfile.lock': GEMFILE_LOCK });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'puma')?.locked).toBe('6.4.2');
      const rails = deps.find((d) => d.name === 'rails');
      expect(rails?.locked).toBe('7.1.0');
      expect(rails?.purl).toBe('pkg:gem/rails@7.1.0');
    }, dir);
  });

  // Comments are not declarations, and an inline comment is not part of the
  // declaration it trails.
  const GEMFILE_WITH_COMMENTS = [
    "source 'https://rubygems.org'",
    "gem 'rack', '~> 3.1'",
    "gem 'redis' # git: https://example.test/not-a-source",
    "# gem 'nokogiri', '~> 1.16'",
    "#gem 'byebug'",
    "#  gem 'pry'",
    "# gem 'evil', git: 'https://example.test/evil'",
    'group :development do',
    "  # gem 'rubocop'",
    "  gem 'rspec'",
    'end',
  ].join('\n');

  it('ignores commented-out gem declarations', async () => {
    const { dir, ws } = mkWorkspace('ruby', { Gemfile: GEMFILE_WITH_COMMENTS });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      expect(deps.map((d) => d.name).sort()).toEqual(['rack', 'redis', 'rspec']);
      // A live gem inside a group block is still a dependency.
      expect(deps.find((d) => d.name === 'rack')?.requested).toBe('~> 3.1');
    }, dir);
  });

  it('does not let an inline comment forge the dependency source type', async () => {
    const { dir, ws } = mkWorkspace('ruby', { Gemfile: GEMFILE_WITH_COMMENTS });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'redis')).toMatchObject({
        sourceType: 'registry',
        status: 'current',
      });
    }, dir);
  });

  // Real Bundler shape: specs at 4-space indent, each spec's own requirements
  // nested one level deeper (6 spaces) under an alphabetically-later gem.
  const GEMFILE_LOCK_NESTED = [
    'GEM',
    '  remote: https://rubygems.org/',
    '  specs:',
    '    actionpack (7.1.4)',
    '      rack (>= 2.2.4)',
    '    puma (6.4.2)',
    '    rack (3.1.8)',
    '    rails (7.1.4)',
    '      actionpack (= 7.1.4)',
    '      rack (>= 2.2.4)',
    '',
    'PLATFORMS',
    '  ruby',
    '',
    'DEPENDENCIES',
    '  actionpack',
    '  puma',
    '  rack',
  ].join('\n');
  const GEMFILE_NESTED = [
    "source 'https://rubygems.org'",
    "gem 'actionpack'",
    "gem 'puma'",
    "gem 'rack'",
  ].join('\n');

  it('ignores nested requirement lines when reading resolved versions', async () => {
    const { dir, ws } = mkWorkspace('ruby', {
      Gemfile: GEMFILE_NESTED,
      'Gemfile.lock': GEMFILE_LOCK_NESTED,
    });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      // `rails` requires these two; its requirement lines are not versions.
      expect(deps.find((d) => d.name === 'actionpack')).toMatchObject({
        locked: '7.1.4',
        purl: 'pkg:gem/actionpack@7.1.4',
      });
      expect(deps.find((d) => d.name === 'rack')).toMatchObject({
        locked: '3.1.8',
        purl: 'pkg:gem/rack@3.1.8',
      });
      // A gem nothing depends on was never affected.
      expect(deps.find((d) => d.name === 'puma')?.locked).toBe('6.4.2');
    }, dir);
  });

  it('never records a constraint operator as a locked version', async () => {
    const { dir, ws } = mkWorkspace('ruby', {
      Gemfile: GEMFILE_NESTED,
      'Gemfile.lock': GEMFILE_LOCK_NESTED,
    });
    await withCleanup(async () => {
      const deps = await new RubyAdapter().inventory(ws, {});
      for (const dep of deps) {
        if (dep.locked !== undefined) expect(dep.locked).not.toMatch(/^[<>=~!^]/);
      }
    }, dir);
  });

  it('returns [] when no Gemfile is found', async () => {
    const { dir, ws } = mkWorkspace('ruby', {});
    await withCleanup(async () => {
      expect(await new RubyAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });
});

// ── C++ adapter ───────────────────────────────────────────────────────

describe('CppAdapter', () => {
  const CONANFILE = ['[requires]', 'boost/1.84.0', 'openssl/3.2.1', '[generators]', 'cmake'].join(
    '\n',
  );
  const VCPKG_JSON = JSON.stringify({
    dependencies: ['fmt', { name: 'spdlog', version: '1.13.0' }],
  });

  it('parses conanfile.txt [requires] section', async () => {
    const { dir, ws } = mkWorkspace('cpp', { 'conanfile.txt': CONANFILE });
    await withCleanup(async () => {
      const deps = await new CppAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('boost');
      expect(names).toContain('openssl');
      expect(deps.find((d) => d.name === 'boost')?.requested).toBe('1.84.0');
    }, dir);
  });

  it('parses vcpkg.json dependencies array', async () => {
    const { dir, ws } = mkWorkspace('cpp', { 'vcpkg.json': VCPKG_JSON });
    await withCleanup(async () => {
      const deps = await new CppAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('fmt');
      expect(names).toContain('spdlog');
    }, dir);
  });

  it('retains vcpkg minimum-version constraints without claiming an exact resolved version', async () => {
    const { dir, ws } = mkWorkspace('cpp', {
      'vcpkg.json': JSON.stringify({
        dependencies: [{ name: 'fmt', 'version>=': '10.2.1' }, 'zlib'],
      }),
    });
    await withCleanup(async () => {
      const deps = await new CppAdapter().inventory(ws, {});
      const fmt = deps.find((dep) => dep.name === 'fmt');
      expect(fmt?.requested).toBe('10.2.1');
      expect(fmt?.purl).not.toContain('@10.2.1');
      expect(deps.find((dep) => dep.name === 'zlib')?.requested).toBeUndefined();
    }, dir);
  });

  it('deduplicates across manifests', async () => {
    const { dir, ws } = mkWorkspace('cpp', {
      'conanfile.txt': CONANFILE,
      'vcpkg.json': VCPKG_JSON,
    });
    await withCleanup(async () => {
      const deps = await new CppAdapter().inventory(ws, {});
      // No duplicate names
      const names = deps.map((d) => d.name);
      expect(new Set(names).size).toBe(names.length);
    }, dir);
  });

  it('returns [] for empty manifests', async () => {
    const { dir, ws } = mkWorkspace('cpp', { 'conanfile.txt': '[requires]\n' });
    await withCleanup(async () => {
      expect(await new CppAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });
});

// ── Elixir adapter ────────────────────────────────────────────────────

describe('ElixirAdapter', () => {
  const MIX_EXS = [
    'defp deps do',
    '  [',
    '    {:phoenix, "~> 1.7.0"},',
    '    {:ecto, "~> 3.10"},',
    '    {:exdoc, "~> 0.30"},',
    '  ]',
    'end',
  ].join('\n');
  // mix.lock is an Elixir map literal written in COLON form, and the tuple
  // carries the version THIRD: {:hex, :name, "version", "outer_checksum", …}.
  // The old fixture put a hash before the version, so even a working parser
  // would have read the hash as the version.
  const MIX_LOCK = [
    '%{',
    '  "phoenix": {:hex, :phoenix, "1.7.14", "abc123", [:mix], [{:jason, "~> 1.0"}], "hexpm", "def456"},',
    '  "ecto": {:hex, :ecto, "3.11.0", "def456", [:mix], [], "hexpm", "aaa111"},',
    '}',
  ].join('\n');

  it('extracts deps from mix.exs', async () => {
    const { dir, ws } = mkWorkspace('elixir', { 'mix.exs': MIX_EXS });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('phoenix');
      expect(names).toContain('ecto');
      expect(names).toContain('exdoc');
    }, dir);
  });

  it('reads locked versions from mix.lock', async () => {
    const { dir, ws } = mkWorkspace('elixir', { 'mix.exs': MIX_EXS, 'mix.lock': MIX_LOCK });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(ws, {});
      const phoenix = deps.find((d) => d.name === 'phoenix');
      // Unguarded: this assertion used to sit behind `if (phoenix?.locked)`,
      // which passed vacuously whenever the lock parse failed — that is how a
      // mix.lock reading nothing at all could stay green.
      expect(phoenix?.locked).toBe('1.7.14');
    }, dir);
  });

  // The locked version is what advisory matching consumes, so it must reach
  // the purl. When the lock parse failed the purl fell back to the mix.exs
  // CONSTRAINT and emitted `pkg:hex/phoenix@~> 1.7.0` — a requirement operator
  // where a version belongs, which no registry can match.
  it('emits a versioned purl from the resolved mix.lock version', async () => {
    const { dir, ws } = mkWorkspace('elixir', { 'mix.exs': MIX_EXS, 'mix.lock': MIX_LOCK });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'phoenix')?.purl).toBe('pkg:hex/phoenix@1.7.14');
      expect(deps.find((d) => d.name === 'ecto')?.purl).toBe('pkg:hex/ecto@3.11.0');
    }, dir);
  });

  // The whole lock, not just the first entry.
  it('resolves every entry in the mix.lock', async () => {
    const { dir, ws } = mkWorkspace('elixir', { 'mix.exs': MIX_EXS, 'mix.lock': MIX_LOCK });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'ecto')?.locked).toBe('3.11.0');
    }, dir);
  });

  // Git/path sources carry no Hex release, so they must not be reported as a
  // resolved registry version.
  it('ignores non-hex mix.lock sources when resolving versions', async () => {
    const { dir, ws } = mkWorkspace('elixir', {
      'mix.exs': MIX_EXS,
      'mix.lock': [
        '%{',
        '  "phoenix": {:hex, :phoenix, "1.7.14", "abc123", [:mix], [], "hexpm", "def456"},',
        '  "local_dep": {:path, "deps/local_dep"},',
        '  "git_dep": {:git, "https://github.com/acme/git_dep", "ff00", []},',
        '}',
      ].join('\n'),
    });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'phoenix')?.locked).toBe('1.7.14');
      // A git/path source has no version to report, so it stays unresolved
      // rather than borrowing a registry version it never had.
      expect(deps.find((d) => d.name === 'git_dep')?.locked).toBeUndefined();
      expect(deps.find((d) => d.name === 'local_dep')?.locked).toBeUndefined();
    }, dir);
  });

  // `hex: :package` names the Hex package when it differs from the app name,
  // and mix.lock records that package as the tuple's second element. The purl
  // is the identity OSV matches on, so it must name the PACKAGE: the app alias
  // purl'd a different (or nonexistent) Hex package.
  it('purls a hex: aliased dep under its Hex package name', async () => {
    const aliased = [
      'defp deps do',
      '  [',
      '    {:phoenix, "~> 1.7.0"},',
      '    {:my_json, "~> 1.4", hex: :jason},',
      '    {:my_decimal, "2.1.1", hex: "decimal"},',
      '  ]',
      'end',
    ].join('\n');
    const lock = [
      '%{',
      '  "my_json": {:hex, :jason, "1.4.1", "c", [:mix], [], "hexpm", "d"},',
      '  "phoenix": {:hex, :phoenix, "1.7.14", "e", [:mix], [], "hexpm", "f"},',
      '}',
    ].join('\n');
    const locked = mkWorkspace('elixir', { 'mix.exs': aliased, 'mix.lock': lock });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(locked.ws, {});
      expect(deps.find((d) => d.name === 'my_json')).toMatchObject({
        locked: '1.4.1',
        purl: 'pkg:hex/jason@1.4.1',
      });
      // Unlocked: the manifest's own `hex:` option (atom or string) names it.
      expect(deps.find((d) => d.name === 'my_decimal')?.purl).toBe('pkg:hex/decimal@2.1.1');
      // Control: an unaliased dep keeps its own name.
      expect(deps.find((d) => d.name === 'phoenix')?.purl).toBe('pkg:hex/phoenix@1.7.14');
    }, locked.dir);
    const unlocked = mkWorkspace('elixir', { 'mix.exs': aliased });
    await withCleanup(async () => {
      const deps = await new ElixirAdapter().inventory(unlocked.ws, {});
      expect(deps.find((d) => d.name === 'my_json')?.purl).toBe('pkg:hex/jason');
    }, unlocked.dir);
  });

  it('returns [] when no mix.exs is found', async () => {
    const { dir, ws } = mkWorkspace('elixir', {});
    await withCleanup(async () => {
      expect(await new ElixirAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });
});

// ── Maven adapter ─────────────────────────────────────────────────────

describe('MavenAdapter', () => {
  const POM_XML = [
    '<project>',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>org.springframework</groupId>',
    '      <artifactId>spring-core</artifactId>',
    '      <version>6.1.0</version>',
    '    </dependency>',
    '    <dependency>',
    '      <groupId>junit</groupId>',
    '      <artifactId>junit</artifactId>',
    '      <version>4.13.2</version>',
    '      <scope>test</scope>',
    '    </dependency>',
    '  </dependencies>',
    '</project>',
  ].join('\n');

  it('extracts dependencies from pom.xml', async () => {
    const { dir, ws } = mkWorkspace('maven', { 'pom.xml': POM_XML });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('org.springframework:spring-core');
      expect(names).toContain('junit:junit');
    }, dir);
  });

  // Maven properties may reference OTHER properties, and the parser stores each
  // property's RAW value. One substitution pass therefore replaced `${a}` with
  // the literal text `${b}` and stopped, leaving the placeholder in the version
  // and so in the purl (`pkg:maven/g/a@${b}`) — an identity no registry can
  // resolve, so the advisory lookup always failed. Chained properties are
  // ordinary practice (one base version, derived artifacts).
  const POM_CHAINED_PROPERTIES = [
    '<project>',
    '  <properties>',
    '    <junit.version>5.10.2</junit.version>',
    '    <junit.jupiter.version>${junit.version}</junit.jupiter.version>',
    '  </properties>',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>org.junit.jupiter</groupId>',
    '      <artifactId>junit-jupiter</artifactId>',
    '      <version>${junit.jupiter.version}</version>',
    '    </dependency>',
    '  </dependencies>',
    '</project>',
  ].join('\n');

  it('resolves a property that references another property', async () => {
    const { dir, ws } = mkWorkspace('maven', { 'pom.xml': POM_CHAINED_PROPERTIES });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'org.junit.jupiter:junit-jupiter')).toMatchObject({
        requested: '5.10.2',
        purl: 'pkg:maven/org.junit.jupiter/junit-jupiter@5.10.2',
      });
    }, dir);
  });

  it('never emits a placeholder inside a purl for a deep property chain', async () => {
    const { dir, ws } = mkWorkspace('maven', {
      'pom.xml': [
        '<project><properties>',
        '  <base.version>2.0.0</base.version>',
        '  <mid.version>${base.version}</mid.version>',
        '  <top.version>${mid.version}</top.version>',
        '</properties><dependencies><dependency>',
        '  <groupId>org.example</groupId>',
        '  <artifactId>demo</artifactId>',
        '  <version>${top.version}</version>',
        '</dependency></dependencies></project>',
      ].join('\n'),
    });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      const purl = deps.find((d) => d.name === 'org.example:demo')?.purl;
      expect(purl).not.toContain('${');
      expect(purl).toBe('pkg:maven/org.example/demo@2.0.0');
    }, dir);
  });

  // An unknown key is left verbatim on purpose: it is not a resolvable version.
  it('leaves an unknown property reference unresolved', async () => {
    const { dir, ws } = mkWorkspace('maven', {
      'pom.xml': [
        '<project><properties><other.version>1.0</other.version></properties>',
        '<dependencies><dependency>',
        '  <groupId>org.example</groupId>',
        '  <artifactId>demo</artifactId>',
        '  <version>${nope.version}</version>',
        '</dependency></dependencies></project>',
      ].join('\n'),
    });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      const demo = deps.find((d) => d.name === 'org.example:demo');
      // The declaration stays visible, but a placeholder is not a version: the
      // purl carries none rather than `@${nope.version}`.
      expect(demo?.requested).toBe('${nope.version}');
      expect(demo?.purl).toBe('pkg:maven/org.example/demo');
    }, dir);
  });

  // Boundary: a mutually recursive pair must terminate, not hang.
  it('terminates on mutually recursive property references', async () => {
    const { dir, ws } = mkWorkspace('maven', {
      'pom.xml': [
        '<project><properties>',
        '  <a.version>${b.version}</a.version>',
        '  <b.version>${a.version}</b.version>',
        '</properties><dependencies><dependency>',
        '  <groupId>org.example</groupId>',
        '  <artifactId>demo</artifactId>',
        '  <version>${a.version}</version>',
        '</dependency></dependencies></project>',
      ].join('\n'),
    });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'org.example:demo')?.purl).toBeDefined();
    }, dir);
  });

  it('resolves a relative manifest against the supplied project root', async () => {
    const { dir, ws } = mkWorkspace('maven', {});
    const nested = join(dir, 'services', 'api');
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(nested, 'pom.xml'), POM_XML);
    const relativeWorkspace: Workspace = {
      ...ws,
      relativeRoot: join('services', 'api'),
      manifests: ['pom.xml'],
    };

    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(relativeWorkspace, { projectRoot: dir });
      expect(deps.map((d) => d.name)).toContain('org.springframework:spring-core');
    }, dir);
  });

  it('maps Maven scopes to TechStack scopes', async () => {
    const { dir, ws } = mkWorkspace('maven', { 'pom.xml': POM_XML });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'junit:junit')?.scope).toBe('development');
      expect(deps.find((d) => d.name === 'org.springframework:spring-core')?.scope).toBe('runtime');
    }, dir);
  });

  it('records requested version from pom.xml', async () => {
    const { dir, ws } = mkWorkspace('maven', { 'pom.xml': POM_XML });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'org.springframework:spring-core')?.requested).toBe(
        '6.1.0',
      );
    }, dir);
  });

  it('emits purls with the canonical maven namespace that parsePurlEcosystem resolves', async () => {
    const { dir, ws } = mkWorkspace('maven', { 'pom.xml': POM_XML });
    await withCleanup(async () => {
      const deps = await new MavenAdapter().inventory(ws, {});
      const spring = deps.find((d) => d.name === 'org.springframework:spring-core');
      expect(spring!.purl).toBe('pkg:maven/org.springframework/spring-core@6.1.0');
      // Regression (round r22): the adapter used to emit the raw coordinate as
      // one name segment (`pkg:maven/org.springframework:spring-core@6.1.0`) —
      // a non-canonical purl that spec-conformant consumers (OSV) cannot match.
      expect(parsePurlEcosystem(spring!.purl!)).toEqual({
        ecosystem: 'maven',
        name: 'org.springframework/spring-core',
        version: '6.1.0',
      });
    }, dir);
  });

  it('returns [] when no pom.xml is found', async () => {
    const { dir, ws } = mkWorkspace('maven', {});
    await withCleanup(async () => {
      expect(await new MavenAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });

  it('strips UTF-8 BOM from NuGet packages.lock.json', async () => {
    const { dir, ws } = mkWorkspace('dotnet', {
      'App.csproj':
        '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Serilog" Version="4.*" /></ItemGroup></Project>',
      'packages.lock.json': `\uFEFF${JSON.stringify({
        version: 1,
        dependencies: {
          'net8.0': { Serilog: { type: 'Direct', requested: '[4.0.0, )', resolved: '4.2.0' } },
        },
      })}`,
    });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, { projectRoot: dir });
      expect(deps[0]?.locked).toBe('4.2.0');
    }, dir);
  });
});
