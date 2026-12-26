import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  dotNetAdapter,
  type EcosystemAdapter,
  elixirAdapter,
  generateUpgradePlan,
  npmAdapter,
  phpAdapter,
  pythonAdapter,
  rubyAdapter,
  rustAdapter,
  type Snapshot,
  toCycloneDX,
  toSpdx,
} from '../src/index.js';

let root: string;
beforeEach(() => {
  mkdirSync(join(import.meta.dirname, '../../../.temp_files'), { recursive: true });
  root = mkdtempSync(join(import.meta.dirname, '../../../.temp_files/graph-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const fixtures: [EcosystemAdapter, string, string, string, string, string][] = [
  ...(['yarn.lock', 'yarn.lock', 'bun.lock'] as const).map(
    (file, i): [EcosystemAdapter, string, string, string, string, string] => [
      npmAdapter,
      'package.json',
      '{"dependencies":{"outer":"^1"}}',
      file,
      [
        'outer@^1:\n  version "1.1.0"\n  dependencies:\n    leaf "^2"\nleaf@^2:\n  version "2.0.0"\nleaf@^1:\n  version "1.0.0"',
        '"outer@npm:^1":\n  version: 1.1.0\n  dependencies:\n    leaf: "npm:^2"\n"leaf@npm:^2":\n  version: 2.0.0',
        '{"packages":{"outer":["outer@1.1.0","",{"dependencies":{"leaf":"^2"}}],"outer/leaf":["leaf@2.0.0"],"leaf":["leaf@1.0.0"],}}',
      ][i] ?? '',
      'leaf',
    ],
  ),
  [
    elixirAdapter,
    'mix.exs',
    'defp deps do\n [\n {:outer, "~> 1.0"}\n ]\nend',
    'mix.lock',
    '%{\n "outer": {:hex, :outer, "1.1.0", "hash", [:mix], [{:leaf, "~> 2", [hex: :leaf, optional: false]}], "hexpm"},\n "leaf": {:hex, :leaf, "2.0.0", "hash", [:mix], [], "hexpm"}\n}',
    'leaf',
  ],
  [
    rustAdapter,
    'Cargo.toml',
    '[dependencies]\nouter="1"',
    'Cargo.lock',
    '[[package]]\nname = "outer"\nversion = "1.1.0"\nsource = "registry+crates"\ndependencies = [\n "leaf 2.0.0",\n]\n[[package]]\nname = "leaf"\nversion = "1.0.0"\nsource = "registry+crates"\n[[package]]\nname = "leaf"\nversion = "2.0.0"\nsource = "registry+crates"',
    'leaf',
  ],
  [
    pythonAdapter,
    'requirements.txt',
    'outer>=1',
    'poetry.lock',
    '[[package]]\nname = "outer"\nversion = "1.1.0"\n[package.dependencies]\nSome_Leaf = "^2"\n[[package]]\nname = "some.leaf"\nversion = "2.0.0"',
    'some-leaf',
  ],
  [
    pythonAdapter,
    'requirements.txt',
    'outer>=1',
    'uv.lock',
    '[[package]]\nname = "outer"\nversion = "1.1.0"\ndependencies = [{ name = "leaf" }]\n[[package]]\nname = "leaf"\nversion = "2.0.0"',
    'leaf',
  ],
  [
    phpAdapter,
    'composer.json',
    '{"require":{"vendor/outer":"^1"}}',
    'composer.lock',
    '{"packages":[{"name":"vendor/outer","version":"1.1.0","require":{"vendor/leaf":"^2","php":"8"}},{"name":"vendor/leaf","version":"2.0.0","license":["MIT"]}]}',
    'vendor/leaf',
  ],
  [
    rubyAdapter,
    'Gemfile',
    "gem 'outer'",
    'Gemfile.lock',
    'GEM\n  specs:\n    outer (1.1.0)\n      leaf (>= 2)\n    leaf (2.0.0)\n',
    'leaf',
  ],
  [
    dotNetAdapter,
    'demo.csproj',
    '<Project><PackageReference Include="Outer" Version="1.1.0"/></Project>',
    'packages.lock.json',
    '{"dependencies":{"net8.0":{"Outer":{"type":"Direct","resolved":"1.1.0","dependencies":{"leaf":"2"}},"Leaf":{"type":"Transitive","resolved":"2.0.0"}}}}',
    'Leaf',
  ],
  [
    npmAdapter,
    'package.json',
    '{"dependencies":{"outer":"^1"}}',
    'pnpm-lock.yaml',
    "lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      outer: 1.1.0\npackages:\n  outer@1.1.0: {}\n  leaf@2.0.0: {}\nsnapshots:\n  outer@1.1.0:\n    dependencies:\n      leaf: 2.0.0\n  leaf@2.0.0: {}",
    'leaf',
  ],
];
it.each(fixtures)(
  'resolves %s via %s and offers parent review, not a direct install',
  async (adapter, manifest, body, lock, text, name) => {
    writeFileSync(join(root, manifest), body);
    writeFileSync(join(root, lock), text);
    const deps = await adapter.inventory(
      {
        id: 'w',
        relativeRoot: '.',
        ecosystem: adapter.ecosystem,
        confidence: 1,
        coverage: 'full',
        manifests: [manifest],
        lockfiles: [join(root, lock)],
      },
      { projectRoot: root, includeTransitive: true },
    );
    const parent = deps.find((d) => d.direct);
    const child = deps.find((d) => d.name === name && d.locked === '2.0.0');
    expect(child?.parentIds).toEqual([parent?.id]);
    expect(deps.filter((d) => d.parentIds?.length)).toHaveLength(1);
    if (!child || !parent) throw new Error('incomplete graph');
    const snapshot: Snapshot = {
      id: 's',
      projectId: 'p',
      targetRoot: root,
      createdAt: '2026-01-01',
      fingerprint: 'f',
      workspaces: [],
      coverage: 'full',
      adapterVersion: '1',
      dependencies: deps,
      findings: [
        {
          id: 'f',
          dependencyId: child.id,
          action: 'upgrade_patch',
          type: 'upgrade',
          severity: 'low',
          confidence: 1,
          evidence: [],
          rationale: 'update',
        },
      ],
    };
    const from = deps.indexOf(parent);
    const to = deps.indexOf(child);
    expect(toSpdx(snapshot).relationships).toEqual([
      {
        spdxElementId: `SPDXRef-Package-${from}`,
        relationshipType: 'DEPENDS_ON',
        relatedSpdxElement: `SPDXRef-Package-${to}`,
      },
    ]);
    expect(toCycloneDX(snapshot).dependencies).toEqual([
      { ref: `component-${from}`, dependsOn: [`component-${to}`] },
    ]);
    expect(generateUpgradePlan(snapshot).items[0]).toMatchObject({
      action: 'investigate',
      parentIds: [parent.id],
      suggestedCommand: undefined,
    });
  },
);
