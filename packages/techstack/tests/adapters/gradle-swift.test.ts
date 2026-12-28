import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { gradleAdapter } from '../../src/adapters/gradle.js';
import { swiftAdapter } from '../../src/adapters/swift.js';
import { parsePurlEcosystem } from '../../src/registry/purl.js';
import type { EcosystemId, Workspace } from '../../src/types.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(
  ecosystem: EcosystemId,
  files: Record<string, string>,
  manifests: string[],
  lockfiles: string[] = [],
) {
  const root = mkdtempSync(join(tmpdir(), `techstack-${ecosystem}-`));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, 'utf8');
  }
  const workspace: Workspace = {
    id: `ws-${ecosystem}`,
    relativeRoot: '.',
    ecosystem,
    manifests: manifests.map((name) => join(root, name)),
    lockfiles: lockfiles.map((name) => join(root, name)),
    confidence: 1,
    coverage: 'partial',
  };
  return { root, workspace };
}

describe('GradleAdapter', () => {
  it.each([
    'implementation(name = "library", version = "1.0", group = "org.example")',
    "implementation version: '1.0', group: 'org.example', name: 'library'",
  ])('inventories reordered named coordinates %s', async (source) => {
    const { root, workspace } = fixture('gradle', { 'build.gradle.kts': source }, [
      'build.gradle.kts',
    ]);
    const deps = await gradleAdapter.inventory(workspace, { projectRoot: root });
    expect(deps).toHaveLength(1);
    expect(deps[0]).toMatchObject({ name: 'org.example:library', requested: '1.0' });
  });

  it.each([
    'implementation(platform("org.example:bom:1.0"))',
    "implementation enforcedPlatform('org.example:bom:1.0')",
    'implementation(platform(libs.example.bom))',
    'implementation enforcedPlatform(libs.example.bom)',
  ])('inventories platform dependency %s', async (source) => {
    const { root, workspace } = fixture(
      'gradle',
      {
        'build.gradle.kts': source,
        'gradle/libs.versions.toml': '[libraries]\nexample-bom = "org.example:bom:1.0"',
      },
      ['build.gradle.kts'],
    );
    const deps = await gradleAdapter.inventory(workspace, { projectRoot: root });
    expect(deps).toHaveLength(1);
    expect(deps[0]).toMatchObject({ name: 'org.example:bom', requested: '1.0', direct: true });
  });

  it.each(['compileOnlyApi', 'testCompileOnly'])(
    'inventories %s dependencies',
    async (configuration) => {
      const { root, workspace } = fixture(
        'gradle',
        { 'build.gradle.kts': `${configuration}("org.example:library:1.0")` },
        ['build.gradle.kts'],
      );
      const deps = await gradleAdapter.inventory(workspace, { projectRoot: root });
      expect(deps).toHaveLength(1);
      expect(deps[0]?.name).toBe('org.example:library');
      expect(deps[0]?.scope).toBe(configuration.startsWith('test') ? 'development' : 'build');
    },
  );

  it('parses DSL coordinates, version catalogs, lockfiles, and transitives', async () => {
    const { root, workspace } = fixture(
      'gradle',
      {
        'build.gradle.kts':
          'dependencies { implementation("org.slf4j:slf4j-api:2.0.12")\ntestImplementation(libs.junit.jupiter) }',
        'gradle/libs.versions.toml':
          '[versions]\njunit = "5.10.2"\n[libraries]\njunit-jupiter = { module = "org.junit.jupiter:junit-jupiter", version.ref = "junit" }',
        'gradle.lockfile':
          'org.slf4j:slf4j-api:2.0.13=runtimeClasspath\norg.junit.jupiter:junit-jupiter:5.10.2=testRuntimeClasspath\ncom.google.guava:guava:33.2.1-jre=runtimeClasspath\n',
      },
      ['build.gradle.kts'],
      ['gradle.lockfile'],
    );
    const deps = await gradleAdapter.inventory(workspace, {
      projectRoot: root,
      includeTransitive: true,
    });
    expect(deps.find((dep) => dep.name === 'org.slf4j:slf4j-api')?.locked).toBe('2.0.13');
    expect(deps.find((dep) => dep.name === 'org.junit.jupiter:junit-jupiter')?.scope).toBe(
      'development',
    );
    expect(deps.find((dep) => dep.name === 'com.google.guava:guava')?.direct).toBe(false);
  });

  it('emits purls with the canonical maven namespace that parsePurlEcosystem resolves', async () => {
    const { root, workspace } = fixture(
      'gradle',
      {
        'build.gradle.kts': 'dependencies { implementation("org.slf4j:slf4j-api:2.0.12") }',
      },
      ['build.gradle.kts'],
    );
    const deps = await gradleAdapter.inventory(workspace, { projectRoot: root });
    const slf4j = deps.find((dep) => dep.name === 'org.slf4j:slf4j-api');
    expect(slf4j!.purl).toBe('pkg:maven/org.slf4j/slf4j-api@2.0.12');
    // Regression (round r22): the adapter used to emit
    // `pkg:maven/org.slf4j:slf4j-api@2.0.12` — a non-canonical purl that
    // spec-conformant consumers (OSV) cannot match.
    expect(parsePurlEcosystem(slf4j!.purl!)).toEqual({
      ecosystem: 'maven',
      name: 'org.slf4j/slf4j-api',
      version: '2.0.12',
    });
  });
});

describe('SwiftAdapter', () => {
  it('parses Package.swift, Package.resolved, revisions, and transitives', async () => {
    const { root, workspace } = fixture(
      'swift',
      {
        'Package.swift':
          '.package(url: "https://github.com/apple/swift-argument-parser.git", from: "1.2.0")',
        'Package.resolved': JSON.stringify({
          version: 2,
          pins: [
            {
              identity: 'swift-argument-parser',
              location: 'https://github.com/apple/swift-argument-parser.git',
              state: { version: '1.3.0', revision: 'abc' },
            },
            {
              identity: 'swift-log',
              location: 'https://github.com/apple/swift-log.git',
              state: { revision: 'def' },
            },
          ],
        }),
      },
      ['Package.swift'],
      ['Package.resolved'],
    );
    const deps = await swiftAdapter.inventory(workspace, {
      projectRoot: root,
      includeTransitive: true,
    });
    expect(deps.find((dep) => dep.name === 'swift-argument-parser')?.locked).toBe('1.3.0');
    expect(deps.find((dep) => dep.name === 'swift-log')?.direct).toBe(false);
    expect(deps.find((dep) => dep.name === 'swift-log')?.purl).toContain('pkg:swift/swift-log@def');
  });

  // Swift 5.2+ expresses requirements with static members; requiring only the
  // labelled form made the whole declaration unmatchable, so the dependency
  // disappeared from the inventory.
  // Swift 5.5+ spells a bounded requirement as a half-open range string,
  // `.package(url: "…", "1.0.0"..<"2.0.0")`. The requirement group had no
  // alternative for it, so the following comma was not the mandatory `)` and
  // the whole declaration was dropped — the dependency never appeared as a
  // direct row (round r7 fixed the static-member form; the range form is this
  // follow-up). The lower bound is the version the manifest asks for.
  it('parses half-open range requirements ("1.0.0"..<"2.0.0") as direct dependencies', async () => {
    const { root, workspace } = fixture(
      'swift',
      {
        'Package.swift': [
          '// swift-tools-version:5.9',
          'let package = Package(',
          '    name: "proof",',
          '    dependencies: [',
          '        .package(url: "https://github.com/apple/swift-log.git", "1.0.0"..<"2.0.0"),',
          '        .package(url: "https://github.com/apple/swift-collections.git", from: "1.0.0"),',
          '        .package(url: "https://github.com/apple/swift-argument-parser.git", .upToNextMajor(from: "1.2.0")),',
          '    ],',
          ')',
        ].join('\n'),
        'Package.resolved': JSON.stringify({
          version: 2,
          pins: [
            {
              identity: 'swift-log',
              location: 'https://github.com/apple/swift-log.git',
              state: { version: '1.5.3', revision: 'bbb' },
            },
            {
              identity: 'swift-collections',
              location: 'https://github.com/apple/swift-collections.git',
              state: { version: '1.1.0', revision: 'eee' },
            },
            {
              identity: 'swift-argument-parser',
              location: 'https://github.com/apple/swift-argument-parser.git',
              state: { version: '1.3.0', revision: 'aaa' },
            },
          ],
        }),
      },
      ['Package.swift'],
      ['Package.resolved'],
    );
    const deps = await swiftAdapter.inventory(workspace, { projectRoot: root });
    // The range declaration is inventoried at all, alongside both other forms.
    expect(deps.map((dep) => dep.name).sort()).toEqual([
      'swift-argument-parser',
      'swift-collections',
      'swift-log',
    ]);
    expect(deps.find((dep) => dep.name === 'swift-log')).toMatchObject({
      direct: true,
      // Lower bound is the requested version bound; the pin supplies `locked`.
      requested: '1.0.0',
      locked: '1.5.3',
    });
  });

  // The closed form spells the same bounded requirement with Swift's inclusive
  // range operator (`...`). The half-open alternative's `<?` cannot match the
  // third dot, so the declaration used to fall through every requirement
  // alternative: the manifest row vanished and the dependency degraded to a
  // transitive-only lockfile row without a requested bound.
  it('parses closed range requirements ("1.0.0"..."2.0.0") as direct dependencies', async () => {
    const { root, workspace } = fixture(
      'swift',
      {
        'Package.swift': [
          '// swift-tools-version:5.9',
          'let package = Package(',
          '    name: "proof",',
          '    dependencies: [',
          '        .package(url: "https://github.com/apple/swift-log.git", "1.0.0"..."2.0.0"),',
          '        .package(url: "https://github.com/apple/swift-collections.git", "1.0.0"..<"2.0.0"),',
          '    ],',
          ')',
        ].join('\n'),
        'Package.resolved': JSON.stringify({
          version: 2,
          pins: [
            {
              identity: 'swift-log',
              location: 'https://github.com/apple/swift-log.git',
              state: { version: '1.5.4', revision: 'lll' },
            },
            {
              identity: 'swift-collections',
              location: 'https://github.com/apple/swift-collections.git',
              state: { version: '1.1.0', revision: 'eee' },
            },
          ],
        }),
      },
      ['Package.swift'],
      ['Package.resolved'],
    );
    const deps = await swiftAdapter.inventory(workspace, {
      projectRoot: root,
      includeTransitive: true,
    });
    // Closed range is a direct row whose requested bound is the lower bound.
    expect(deps.find((dep) => dep.name === 'swift-log')).toMatchObject({
      direct: true,
      requested: '1.0.0',
      locked: '1.5.4',
    });
    // The half-open spelling keeps working alongside the closed form.
    expect(deps.find((dep) => dep.name === 'swift-collections')).toMatchObject({
      direct: true,
      requested: '1.0.0',
    });
  });

  // A v1 Package.resolved pin carries `package`, the deprecated DISPLAY name,
  // and SwiftPM derives the identity from `repositoryURL`. Keyed by name, a pin
  // whose name differs from its repository (`Firebase` / firebase-ios-sdk.git)
  // never met its manifest row: the direct dependency lost its locked version
  // and the pin came back as a second, transitive `firebase` row.
  it('keys v1 Package.resolved pins by their repositoryURL identity, not the display name', async () => {
    const { root, workspace } = fixture(
      'swift',
      {
        'Package.swift': [
          '.package(url: "https://github.com/firebase/firebase-ios-sdk.git", from: "10.0.0"),',
          '.package(url: "https://github.com/apple/swift-argument-parser", from: "1.2.0"),',
        ].join('\n'),
        'Package.resolved': JSON.stringify({
          object: {
            pins: [
              {
                package: 'Firebase',
                repositoryURL: 'https://github.com/firebase/firebase-ios-sdk.git',
                state: { branch: null, revision: 'f1', version: '10.18.0' },
              },
              {
                package: 'swift-argument-parser',
                repositoryURL: 'https://github.com/apple/swift-argument-parser',
                state: { branch: null, revision: 'a1', version: '1.3.0' },
              },
              {
                package: 'SwiftProtobuf',
                repositoryURL: 'https://github.com/apple/swift-protobuf.git',
                state: { branch: null, revision: 'p1', version: '1.25.2' },
              },
            ],
          },
          version: 1,
        }),
      },
      ['Package.swift'],
      ['Package.resolved'],
    );
    const deps = await swiftAdapter.inventory(workspace, {
      projectRoot: root,
      includeTransitive: true,
    });
    expect(deps.map((dep) => [dep.name, dep.direct, dep.locked])).toEqual([
      ['firebase-ios-sdk', true, '10.18.0'],
      ['swift-argument-parser', true, '1.3.0'],
      ['swift-protobuf', false, '1.25.2'],
    ]);
  });

  it('parses static-member requirements (.upToNextMajor/.exact) as direct dependencies', async () => {
    const { root, workspace } = fixture(
      'swift',
      {
        'Package.swift': [
          '// swift-tools-version:5.9',
          'let package = Package(',
          '    name: "proof",',
          '    dependencies: [',
          '        .package(url: "https://github.com/apple/swift-argument-parser.git", .upToNextMajor(from: "1.2.0")),',
          '        .package(url: "https://github.com/apple/swift-nio.git", .exact("2.60.0")),',
          '        .package(url: "https://github.com/apple/swift-collections.git", from: "1.0.0"),',
          '        .package(path: "../local-pkg"),',
          '    ],',
          ')',
        ].join('\n'),
        'Package.resolved': JSON.stringify({
          version: 2,
          pins: [
            {
              identity: 'swift-argument-parser',
              location: 'https://github.com/apple/swift-argument-parser.git',
              state: { version: '1.3.0', revision: 'aaa' },
            },
            {
              identity: 'swift-nio',
              location: 'https://github.com/apple/swift-nio.git',
              state: { version: '2.60.0', revision: 'ccc' },
            },
            {
              identity: 'swift-collections',
              location: 'https://github.com/apple/swift-collections.git',
              state: { version: '1.1.0', revision: 'eee' },
            },
          ],
        }),
      },
      ['Package.swift'],
      ['Package.resolved'],
    );
    const deps = await swiftAdapter.inventory(workspace, { projectRoot: root });
    expect(deps.map((dep) => dep.name).sort()).toEqual([
      'local-pkg',
      'swift-argument-parser',
      'swift-collections',
      'swift-nio',
    ]);
    expect(deps.find((dep) => dep.name === 'swift-argument-parser')).toMatchObject({
      requested: '1.2.0',
      locked: '1.3.0',
      direct: true,
    });
    expect(deps.find((dep) => dep.name === 'swift-nio')?.requested).toBe('2.60.0');
    // The legacy labelled form keeps working.
    expect(deps.find((dep) => dep.name === 'swift-collections')?.requested).toBe('1.0.0');
  });
});
