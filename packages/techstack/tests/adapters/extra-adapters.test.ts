import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DartAdapter } from '../../src/adapters/dart.js';
import { DotNetAdapter } from '../../src/adapters/dotnet.js';
import { PhpAdapter } from '../../src/adapters/php.js';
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

describe('DartAdapter', () => {
  const PUBSPEC = [
    'name: my_app',
    'environment:',
    '  sdk: ">=3.0.0 <4.0.0"',
    'dependencies:',
    '  http: ^1.2.0',
    '  flutter:',
    '    sdk: flutter',
    'dev_dependencies:',
    '  test: ^1.24.0',
  ].join('\n');
  const PUBSPEC_LOCK = [
    'packages:',
    '  http:',
    '    version: "1.2.2"',
    '  test:',
    '    version: "1.25.0"',
  ].join('\n');

  it('extracts runtime and dev dependencies from pubspec.yaml', async () => {
    const { dir, ws } = mkWorkspace('dart', { 'pubspec.yaml': PUBSPEC });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('http');
      expect(names).toContain('test');
      expect(deps.find((d) => d.name === 'http')?.scope).toBe('runtime');
      expect(deps.find((d) => d.name === 'test')?.scope).toBe('development');
    }, dir);
  });

  it('reads locked versions from pubspec.lock', async () => {
    const { dir, ws } = mkWorkspace('dart', {
      'pubspec.yaml': PUBSPEC,
      'pubspec.lock': PUBSPEC_LOCK,
    });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'http')?.locked).toBe('1.2.2');
    }, dir);
  });

  it('skips sdk: flutter dependencies', async () => {
    const { dir, ws } = mkWorkspace('dart', { 'pubspec.yaml': PUBSPEC });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'flutter')).toBeUndefined();
    }, dir);
  });

  it('emits purls with the canonical pub type that parsePurlEcosystem resolves', async () => {
    const { dir, ws } = mkWorkspace('dart', {
      'pubspec.yaml': PUBSPEC,
      'pubspec.lock': PUBSPEC_LOCK,
    });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      const http = deps.find((d) => d.name === 'http');
      expect(http!.purl).toMatch(/^pkg:pub\//);
      // Regression (round r20): the adapter used to emit `pkg:dart/…` — a
      // purl type this package's own identity resolver cannot resolve, so
      // SBOM identities and OSV advisory queries silently failed.
      expect(parsePurlEcosystem(http!.purl!)).toEqual({
        ecosystem: 'dart',
        name: 'http',
        version: '1.2.2',
      });
    }, dir);
  });

  // A constraint written anywhere but inline (bare `name:`, the block `version:`
  // key, a flow mapping, or a custom-host mapping) used to leave the parser's
  // `*` placeholder in place, which the adapter then discarded as if it were an
  // SDK entry — the dependency disappeared from the inventory.
  it('inventories bare, map-form and hosted declarations', async () => {
    const PUBSPEC_FORMS = [
      'name: my_app',
      'dependencies:',
      '  http: ^1.2.0',
      '  collection:',
      '  archive:',
      '    version: ^3.4.0',
      '  intl: {version: ^0.19.0}',
      '  private_pkg:',
      '    hosted: https://pub.example.com',
      '    version: ^2.0.0',
      '  flutter:',
      '    sdk: flutter',
      'dev_dependencies:',
      '  test: ^1.24.0',
    ].join('\n');
    const LOCK_FORMS = [
      'packages:',
      '  http:',
      '    version: "1.2.2"',
      '  collection:',
      '    version: "1.19.0"',
      '  archive:',
      '    version: "3.6.1"',
      '  intl:',
      '    version: "0.19.0"',
      '  private_pkg:',
      '    version: "2.0.1"',
      '  test:',
      '    version: "1.25.0"',
    ].join('\n');
    const { dir, ws } = mkWorkspace('dart', {
      'pubspec.yaml': PUBSPEC_FORMS,
      'pubspec.lock': LOCK_FORMS,
    });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      expect(deps.map((d) => d.name).sort()).toEqual([
        'archive',
        'collection',
        'http',
        'intl',
        'private_pkg',
        'test',
      ]);
      expect(deps.find((d) => d.name === 'archive')).toMatchObject({
        requested: '^3.4.0',
        locked: '3.6.1',
      });
      expect(deps.find((d) => d.name === 'intl')?.requested).toBe('^0.19.0');
      expect(deps.find((d) => d.name === 'private_pkg')).toMatchObject({
        requested: '^2.0.0',
        locked: '2.0.1',
      });
      // A bare declaration reports no requested version and no invented `@*`.
      expect(deps.find((d) => d.name === 'collection')?.requested).toBeUndefined();
      expect(deps.find((d) => d.name === 'collection')?.locked).toBe('1.19.0');
      expect(deps.every((d) => !(d.purl ?? '').includes('@*'))).toBe(true);
      // SDK-provided packages stay excluded.
      expect(deps.find((d) => d.name === 'flutter')).toBeUndefined();
    }, dir);
  });

  it('has manifest evidence on every dep', async () => {
    const { dir, ws } = mkWorkspace('dart', { 'pubspec.yaml': PUBSPEC });
    await withCleanup(async () => {
      const deps = await new DartAdapter().inventory(ws, {});
      for (const d of deps) expect(d.evidence.some((e) => e.kind === 'manifest')).toBe(true);
    }, dir);
  });

  it('returns [] when no pubspec.yaml is found', async () => {
    const { dir, ws } = mkWorkspace('dart', {});
    await withCleanup(async () => {
      expect(await new DartAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });
});

// ── PHP adapter ───────────────────────────────────────────────────────

describe('PhpAdapter', () => {
  const COMPOSER_JSON = JSON.stringify({
    require: { 'monolog/monolog': '^3.0', 'ext-json': '*' },
    'require-dev': { 'phpunit/phpunit': '^10.0' },
  });
  const COMPOSER_LOCK = JSON.stringify({
    packages: [{ name: 'monolog/monolog', version: '3.5.0' }],
    'packages-dev': [{ name: 'phpunit/phpunit', version: '10.5.0' }],
  });

  it('extracts runtime and dev dependencies from composer.json', async () => {
    const { dir, ws } = mkWorkspace('php', { 'composer.json': COMPOSER_JSON });
    await withCleanup(async () => {
      const deps = await new PhpAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('monolog/monolog');
      expect(names).toContain('phpunit/phpunit');
      expect(deps.find((d) => d.name === 'monolog/monolog')?.scope).toBe('runtime');
      expect(deps.find((d) => d.name === 'phpunit/phpunit')?.scope).toBe('development');
    }, dir);
  });

  it('reads locked versions from composer.lock', async () => {
    const { dir, ws } = mkWorkspace('php', {
      'composer.json': COMPOSER_JSON,
      'composer.lock': COMPOSER_LOCK,
    });
    await withCleanup(async () => {
      const deps = await new PhpAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'monolog/monolog')?.locked).toBe('3.5.0');
    }, dir);
  });

  it('emits purls with the canonical composer type that parsePurlEcosystem resolves', async () => {
    const { dir, ws } = mkWorkspace('php', {
      'composer.json': COMPOSER_JSON,
      'composer.lock': COMPOSER_LOCK,
    });
    await withCleanup(async () => {
      const deps = await new PhpAdapter().inventory(ws, {});
      const monolog = deps.find((d) => d.name === 'monolog/monolog');
      expect(monolog!.purl).toMatch(/^pkg:composer\//);
      // Regression (round r20): the adapter used to emit
      // `pkg:php/monolog%2Fmonolog@3.5.0` — a purl type this package's own
      // identity resolver cannot resolve. The canonical form splits the
      // composer vendor/package into namespace/name.
      expect(parsePurlEcosystem(monolog!.purl!)).toEqual({
        ecosystem: 'php',
        name: 'monolog/monolog',
        version: '3.5.0',
      });
    }, dir);
  });

  it('does not inventory Composer platform requirements as packages', async () => {
    const { dir, ws } = mkWorkspace('php', {
      'composer.json': JSON.stringify({
        require: {
          php: '>=8.2',
          'ext-json': '*',
          'lib-openssl': '*',
          'composer-runtime-api': '^2.2',
          'monolog/monolog': '^3.0',
          // Vendor-prefixed name: a real package, not a platform package.
          'composer/composer': '^2.7',
        },
        'require-dev': { 'ext-xdebug': '*', 'phpunit/phpunit': '^10.0' },
      }),
      'composer.lock': JSON.stringify({
        packages: [
          { name: 'monolog/monolog', version: '3.5.0' },
          { name: 'composer/composer', version: '2.7.7' },
        ],
        'packages-dev': [{ name: 'phpunit/phpunit', version: '10.5.0' }],
        platform: { php: '>=8.2', 'ext-json': '*' },
        'platform-dev': { 'ext-xdebug': '*' },
      }),
    });
    await withCleanup(async () => {
      const deps = await new PhpAdapter().inventory(ws, {});
      expect(deps.map((d) => d.name).sort()).toEqual([
        'composer/composer',
        'monolog/monolog',
        'phpunit/phpunit',
      ]);
      for (const platform of [
        'php',
        'ext-json',
        'ext-xdebug',
        'lib-openssl',
        'composer-runtime-api',
      ]) {
        expect(deps.find((d) => d.name === platform)).toBeUndefined();
      }
      // Platform requirements never resolve to a lockfile package.
      expect(deps.filter((d) => d.locked === undefined)).toEqual([]);
    }, dir);
  });

  it('classifies path and git specs correctly', async () => {
    const cj = JSON.stringify({
      require: {
        'local/pkg': 'path:/some/local',
        'git/pkg': 'git@github.com:org/repo.git',
        'normal/pkg': '^1.0',
      },
    });
    const { dir, ws } = mkWorkspace('php', { 'composer.json': cj });
    await withCleanup(async () => {
      const deps = await new PhpAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'local/pkg')?.status).toBe('local_path');
      expect(deps.find((d) => d.name === 'local/pkg')?.sourceType).toBe('path');
      expect(deps.find((d) => d.name === 'git/pkg')?.status).toBe('git_dependency');
      expect(deps.find((d) => d.name === 'git/pkg')?.sourceType).toBe('git');
      expect(deps.find((d) => d.name === 'normal/pkg')?.status).toBe('current');
      expect(deps.find((d) => d.name === 'normal/pkg')?.sourceType).toBe('registry');
    }, dir);
  });

  it('returns [] when no composer.json is found', async () => {
    const { dir, ws } = mkWorkspace('php', {});
    await withCleanup(async () => {
      expect(await new PhpAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });
});

// ── .NET adapter ──────────────────────────────────────────────────────

describe('DotNetAdapter', () => {
  const CSPROJ = [
    '<Project Sdk="Microsoft.NET.Sdk">',
    '  <ItemGroup>',
    '    <PackageReference Include="Newtonsoft.Json" Version="13.0.3" />',
    '    <PackageReference Include="Serilog" Version="4.2.0">',
    '      <PrivateAssets>all</PrivateAssets>',
    '    </PackageReference>',
    '    <PackageReference Include="Microsoft.AspNetCore.App" />',
    '  </ItemGroup>',
    '</Project>',
  ].join('\n');
  const ASSETS = JSON.stringify({
    libraries: {
      'Newtonsoft.Json/13.0.3': { type: 'package' },
      'Serilog/4.2.0': { type: 'package' },
    },
  });

  it('extracts PackageReferences from .csproj', async () => {
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSPROJ });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      const names = deps.map((d) => d.name);
      expect(names).toContain('Newtonsoft.Json');
      expect(names).toContain('Serilog');
      expect(names).toContain('Microsoft.AspNetCore.App');
    }, dir);
  });

  it('reads locked versions from project.assets.json', async () => {
    const { dir, ws } = mkWorkspace('dotnet', {
      'App.csproj': CSPROJ,
      'project.assets.json': ASSETS,
    });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'Newtonsoft.Json')?.locked).toBe('13.0.3');
    }, dir);
  });

  // NuGet writes the restore graph to <project>/obj/project.assets.json. These
  // fixtures resolve a version DIFFERENT from the declaration, so the assertion
  // can only pass when the graph was actually read (the older fixture above
  // declares the same version and cannot tell the read from the fallback).
  const ASSETS_SDK = JSON.stringify({
    libraries: { 'Newtonsoft.Json/13.0.3': { type: 'package' } },
  });

  function writeRestoreGraph(dir: string): string {
    mkdirSync(join(dir, 'obj'), { recursive: true });
    const graphPath = join(dir, 'obj', 'project.assets.json');
    writeFileSync(graphPath, ASSETS_SDK);
    return graphPath;
  }

  it('reads the restore graph from the SDK location obj/project.assets.json', async () => {
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSPROJ });
    await withCleanup(async () => {
      const graphPath = writeRestoreGraph(dir);
      const deps = await new DotNetAdapter().inventory({ ...ws, lockfiles: [graphPath] }, {});
      const dep = deps.find((d) => d.name === 'Newtonsoft.Json');
      expect(dep).toMatchObject({
        requested: '13.0.3',
        locked: '13.0.3',
        purl: 'pkg:nuget/Newtonsoft.Json@13.0.3',
      });
      expect(dep?.evidence.some((e) => e.kind === 'lockfile')).toBe(true);
    }, dir);
  });

  it('reports the resolved version instead of a floating declaration', async () => {
    const CSProj_FLOATING = CSPROJ.replace('Version="13.0.3"', 'Version="13.*"');
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSProj_FLOATING });
    await withCleanup(async () => {
      writeRestoreGraph(dir);
      const deps = await new DotNetAdapter().inventory(ws, {});
      const dep = deps.find((d) => d.name === 'Newtonsoft.Json');
      expect(dep).toMatchObject({
        requested: '13.*',
        locked: '13.0.3',
        purl: 'pkg:nuget/Newtonsoft.Json@13.0.3',
      });
    }, dir);
  });

  // The test above resolves the float via the restore graph. This is the other
  // half: with NO graph (a fresh clone, or CI analysing a source tree before
  // `dotnet restore`) the `|| ref.version` fallback fired and reported the
  // CONSTRAINT as the resolved version — `pkg:nuget/Newtonsoft.Json@13.*`, a
  // glob where an identity belongs, unmatchable by any advisory lookup.
  it('does not report a floating declaration as locked when no restore graph exists', async () => {
    const CSProj_FLOATING = CSPROJ.replace('Version="13.0.3"', 'Version="13.*"');
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSProj_FLOATING });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      const dep = deps.find((d) => d.name === 'Newtonsoft.Json');
      // Nothing resolved it, so there is no locked version — and no glob in the
      // purl. The declaration is still available as `requested`.
      expect(dep?.locked).toBeUndefined();
      expect(dep?.purl).toBe('pkg:nuget/Newtonsoft.Json');
      expect(dep?.requested).toBe('13.*');
    }, dir);
  });

  it('does not report a range declaration as locked when no restore graph exists', async () => {
    const { dir, ws } = mkWorkspace('dotnet', {
      'App.csproj': CSPROJ.replace('Version="13.0.3"', 'Version="[5.0.0,6.0.0)"'),
    });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      const dep = deps.find((d) => d.name === 'Newtonsoft.Json');
      expect(dep?.locked).toBeUndefined();
      expect(dep?.purl).not.toContain('[');
      expect(dep?.requested).toBe('[5.0.0,6.0.0)');
    }, dir);
  });

  // A CONCRETE declaration is still a usable stand-in with no graph, so the
  // fix must not empty out every versionless-restore inventory.
  it('still reports a concrete declaration as locked when no restore graph exists', async () => {
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSPROJ });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      expect(deps.find((d) => d.name === 'Newtonsoft.Json')).toMatchObject({
        locked: '13.0.3',
        purl: 'pkg:nuget/Newtonsoft.Json@13.0.3',
      });
    }, dir);
  });

  it('returns [] when no .csproj is found', async () => {
    const { dir, ws } = mkWorkspace('dotnet', {});
    await withCleanup(async () => {
      expect(await new DotNetAdapter().inventory(ws, {})).toEqual([]);
    }, dir);
  });

  it('emits purls with the canonical nuget type that parsePurlEcosystem resolves', async () => {
    const { dir, ws } = mkWorkspace('dotnet', { 'App.csproj': CSPROJ });
    await withCleanup(async () => {
      const deps = await new DotNetAdapter().inventory(ws, {});
      const dep = deps.find((d) => d.name === 'Newtonsoft.Json');
      expect(dep!.purl).toMatch(/^pkg:nuget\//);
      // Regression (round r20): the adapter used to emit `pkg:dotnet/…` — a
      // purl type this package's own identity resolver cannot resolve, so
      // SBOM identities and OSV advisory queries silently failed.
      expect(parsePurlEcosystem(dep!.purl!)).toEqual({
        ecosystem: 'dotnet',
        name: 'Newtonsoft.Json',
        version: '13.0.3',
      });
    }, dir);
  });
});

// ── Ruby adapter ──────────────────────────────────────────────────────
