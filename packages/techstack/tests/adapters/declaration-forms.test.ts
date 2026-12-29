import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { dartAdapter } from '../../src/adapters/dart.js';
import { gradleAdapter } from '../../src/adapters/gradle.js';
import type { EcosystemAdapter } from '../../src/adapters/interface.js';
import { pythonAdapter } from '../../src/adapters/python.js';
import { rustAdapter } from '../../src/adapters/rust.js';
import { swiftAdapter } from '../../src/adapters/swift.js';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Inventory a folder; the first file is the manifest. */
async function inventory(
  adapter: EcosystemAdapter,
  files: Record<string, string>,
  includeTransitive = false,
) {
  const root = mkdtempSync(join(tmpdir(), 'techstack-forms-'));
  roots.push(root);
  for (const [name, content] of Object.entries(files)) writeFileSync(join(root, name), content);
  return adapter.inventory(
    {
      id: 'w',
      relativeRoot: '.',
      ecosystem: adapter.ecosystem,
      manifests: [join(root, Object.keys(files)[0]!)],
      lockfiles: [],
      confidence: 1,
      coverage: 'full',
    },
    { projectRoot: root, includeTransitive },
  );
}

describe('python', () => {
  it('locks only a full `==` pin of requirements.txt', async () => {
    const deps = await inventory(pythonAdapter, {
      'requirements.txt':
        'django==4.2.*\nrequests==2.31.0,!=2.31.1\nflask===3.0.3 ; python_version > "3.8"\nuvicorn==0.30.0 \\\n    --hash=sha256:aa\n',
    });
    expect(deps.map((dep) => [dep.name, dep.locked])).toEqual([
      ['django', undefined],
      ['requests', '2.31.0'],
      ['flask', '3.0.3'],
      ['uvicorn', '0.30.0'],
    ]);
    expect(deps[0]).toMatchObject({ purl: 'pkg:pypi/django', requested: '==4.2.*' });
  });

  it('reports every version uv locked for one package', async () => {
    const entry = (name: string, version: string) =>
      `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = { registry = "https://pypi.org/simple" }\n`;
    const deps = await inventory(
      pythonAdapter,
      {
        'pyproject.toml': '[project]\ndependencies = ["scipy"]\n',
        'uv.lock': [
          entry('numpy', '2.0.2'),
          entry('numpy', '2.2.6'),
          entry('scipy', '1.13.1'),
          entry('scipy', '1.15.3'),
          entry('six', '1.17.0'),
        ].join('\n'),
      },
      true,
    );
    expect(deps.map((dep) => [dep.id, dep.direct])).toEqual([
      ['dep-w-scipy', true],
      ['dep-w-numpy@2.0.2', false],
      ['dep-w-numpy@2.2.6', false],
      ['dep-w-scipy@1.13.1', false],
      ['dep-w-six', false],
    ]);
  });

  it('reads the legacy `[tool.uv] dev-dependencies` list', async () => {
    const deps = await inventory(pythonAdapter, {
      'pyproject.toml':
        '[project]\ndependencies = ["flask"]\n\n[tool.uv]\ndev-dependencies = [\n  "pytest==8.3.3",\n]\n',
    });
    expect(deps.map((dep) => [dep.name, dep.scope])).toEqual([
      ['flask', 'runtime'],
      ['pytest', 'development'],
    ]);
  });
});

describe('gradle', () => {
  it('reads variant, source-set, kapt and ksp configurations', async () => {
    const deps = await inventory(gradleAdapter, {
      'build.gradle.kts':
        'dependencies {\n  androidTestImplementation("a:at:1.0")\n  debugImplementation(platform("a:debug:1.0"))\n  latestImplementation("a:latest:1.0")\n  kapt("a:kapt:1.0")\n  kspAndroid("a:ksp:1.0")\n  testAnnotationProcessor("a:tap:1.0")\n  println("a:not:1.0")\n  restApi("http://host:8080/x")\n}\n',
    });
    expect(deps.map((dep) => [dep.name, dep.scope])).toEqual([
      ['a:at', 'development'],
      ['a:debug', 'runtime'],
      ['a:latest', 'runtime'],
      ['a:kapt', 'build'],
      ['a:ksp', 'build'],
      ['a:tap', 'development'],
    ]);
  });

  it('keeps the artifact type and the strict marker out of the version', async () => {
    const deps = await inventory(gradleAdapter, {
      'build.gradle':
        "dependencies {\n  implementation 'a:aar:5.13.0@aar'\n  implementation 'a:bare@aar'\n  implementation 'a:strict:1.7.15!!'\n  implementation 'a:range:[1.7, 1.8[!!1.7.25'\n  implementation 'a:cls:1.0:sources@jar'\n}\n",
    });
    expect(deps.map((dep) => dep.purl)).toEqual([
      'pkg:maven/a/aar@5.13.0',
      'pkg:maven/a/bare',
      'pkg:maven/a/strict@1.7.15',
      'pkg:maven/a/range',
      'pkg:maven/a/cls@1.0',
    ]);
  });
});

describe('swift', () => {
  it('keeps a package whose requirement or trailing arguments it cannot read', async () => {
    const deps = await inventory(swiftAdapter, {
      'Package.swift':
        '.package(url: "https://x/a/traits.git", from: "2.0.0", traits: ["Foo"]),\n.package(url: "https://x/a/literal.git", from: Version(3, 0, 0)),\n.package(url: "https://x/a/plain.git", .exact("1.0.0")),\n',
    });
    expect(deps.map((dep) => [dep.name, dep.requested])).toEqual([
      ['traits', '2.0.0'],
      ['literal', undefined],
      ['plain', '1.0.0'],
    ]);
  });
});

describe('dart', () => {
  it('keeps a git dependency in a repository subdirectory a git dependency', async () => {
    const deps = await inventory(dartAdapter, {
      'pubspec.yaml':
        'dependencies:\n  mono:\n    git:\n      url: https://x/mono.git\n      path: packages/mono\n  local:\n    path: ../local\n',
    });
    expect(deps.map((dep) => [dep.name, dep.sourceType])).toEqual([
      ['mono', 'git'],
      ['local', 'path'],
    ]);
  });

  it('adds lock-only packages when transitive dependencies are requested', async () => {
    const entry = (name: string, source: string) =>
      `  ${name}:\n    dependency: transitive\n    source: ${source}\n    version: "1.0.0"\n`;
    const files = {
      'pubspec.yaml': 'dependencies:\n  flutter:\n    sdk: flutter\n  http: ^1.0.0\n',
      'pubspec.lock': `packages:\n${entry('flutter', 'sdk')}${entry('http', 'hosted')}${entry('http_parser', 'hosted')}${entry('sky_engine', 'sdk')}${entry('forked', 'git')}${entry('sibling', 'path')}`,
    };
    expect((await inventory(dartAdapter, files)).map((dep) => dep.name)).toEqual(['http']);
    const deps = await inventory(dartAdapter, files, true);
    expect(deps.map((dep) => [dep.name, dep.direct, dep.status, dep.purl])).toEqual([
      ['http', true, 'current', 'pkg:pub/http@1.0.0'],
      ['http_parser', false, 'current', 'pkg:pub/http_parser@1.0.0'],
      ['forked', false, 'git_dependency', undefined],
      ['sibling', false, 'local_path', undefined],
    ]);
  });
});

describe('rust', () => {
  it('reads dotted keys as one dependency table', async () => {
    const deps = await inventory(rustAdapter, {
      'Cargo.toml':
        '[dependencies]\nserde.version = "1.0"\nserde.features = ["derive"]\nfork.git = "https://x/fork"\nlog = "0.4"\nold.package = "rand"\nold.version = "0.7"\n',
    });
    expect(deps.map((dep) => [dep.name, dep.requested, dep.sourceType])).toEqual([
      ['serde', '1.0', 'registry'],
      ['fork', undefined, 'git'],
      ['log', '0.4', 'registry'],
      ['rand', '0.7', 'registry'],
    ]);
  });
});
