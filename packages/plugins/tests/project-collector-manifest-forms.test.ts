/** Manifest, changelog and git forms the project collectors have to read correctly. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { collectChangeRisk } from '../src/change-risk-classifier/project.js';
import { collectDependencyDrift } from '../src/dependency-drift-detector/project.js';
import { type EvidenceFinding, resolveWorkspaces } from '../src/evidence-analyzer/project.js';
import { extractBreakingChanges } from '../src/migration-planner/changelog-parsing.js';
import { collectReleaseReadiness } from '../src/release-readiness/project.js';
import { collectTestImpact } from '../src/test-impact-analyzer/project.js';
import { collectWorkspaceHealth } from '../src/workspace-health/project.js';
import { type TempProject, tempProject } from './helpers/plugin-host.js';

// Each test starts several git processes.
vi.setConfig({ testTimeout: 30_000 });

let project: TempProject;
beforeEach(() => {
  project = tempProject();
});
afterEach(() => project.remove());

const context = () => ({
  root: project.root,
  signal: new AbortController().signal,
  options: {},
});
const rules = (result: { findings: EvidenceFinding[] }) => result.findings.map((f) => f.rule);

it('reads the breaking section conventional-changelog writes with a warning sign (F3727)', () => {
  expect(extractBreakingChanges('### ⚠ BREAKING CHANGES\n\n* drop Node 18')).toEqual([
    'drop Node 18',
  ]);
  expect(extractBreakingChanges('### ⚠️ Breaking\n* a\n### Features\n* b')).toEqual(['a']);
  expect(extractBreakingChanges('### Features\n* b')).toEqual([]);
});

it('classifies scp-style git and plain relative path specs (F3728, F3729)', async () => {
  const drift = async (specs: string[]) => {
    const dependencies = Object.fromEntries(specs.map((spec, i) => [`dep${i}`, spec]));
    project.put('package.json', JSON.stringify({ name: 'x', dependencies }));
    return rules(await collectDependencyDrift(context()));
  };
  expect(await drift(['git@github.com:a/b.git', 'owner/repo#v1'])).toEqual(
    Array(2).fill('non-registry dependency source'),
  );
  expect(await drift(['./x', './libs/x', '../x', '/opt/x', '~/x'])).toEqual(
    Array(5).fill('local path dependency'),
  );
  expect(await drift(['^1.2.3', 'npm:foo@^1', 'workspace:*'])).toEqual([]);
});

it('finds a changelog heading that links the version (F3730)', async () => {
  project.put('package.json', '{"name":"x","version":"1.2.3"}');
  project.put('CHANGELOG.md', '## [1.2.3](https://x.test/compare) (2026-01-01)\n');
  project.commitAll();
  expect(rules(await collectReleaseReadiness(context()))).toEqual([]);
  project.put('CHANGELOG.md', '## [1.2.30](https://x.test/compare)\n');
  project.git('commit', '-qam', 'docs: other');
  expect(rules(await collectReleaseReadiness(context()))).toEqual(['changelog entry missing']);
});

describe('workspace globs', () => {
  it('expands braces (F3731)', async () => {
    for (const dir of ['packages/a', 'apps/b', 'apps/c']) project.put(`${dir}/package.json`, '{}');
    const resolve = (...workspaces: string[]) => resolveWorkspaces(project.root, { workspaces });
    expect((await resolve('{packages,apps}/*')).packages).toEqual([
      'apps/b',
      'apps/c',
      'packages/a',
    ]);
    expect((await resolve('{packages,apps}/*', '!apps/{c,d}')).packages).toEqual([
      'apps/b',
      'packages/a',
    ]);
    expect((await resolve('{none,nowhere}/*')).emptyPatterns).toEqual(['{none,nowhere}/*']);
  });

  it('keeps a workspace package named like a build directory (F3732)', async () => {
    for (const dir of ['packages/build', 'packages/core', 'node_modules/x'])
      project.put(`${dir}/package.json`, '{}');
    const { packages } = await resolveWorkspaces(project.root, {
      workspaces: ['packages/*', '*/*'],
    });
    expect(packages).toEqual(['packages/build', 'packages/core']);
  });
});

describe('change risk', () => {
  it('reads diff paths whatever prefix the user configured (F3733)', async () => {
    project.put('.github/workflows/ci.yml', 'a: 1\n');
    project.commitAll();
    project.put('.github/workflows/ci.yml', 'a: 2\n');
    for (const option of ['diff.mnemonicPrefix', 'diff.noprefix']) {
      project.git('config', option, 'true');
      const { findings } = await collectChangeRisk(context());
      expect(findings.map((f) => f.file)).toContain('.github/workflows/ci.yml');
      project.git('config', '--unset', option);
    }
  });

  it('sees a changed binary lockfile (F3734)', async () => {
    project.put('bun.lockb', '\0a');
    project.commitAll();
    project.put('bun.lockb', '\0b');
    const result = await collectChangeRisk(context());
    expect(result.findings.map((f) => [f.rule, f.file])).toEqual([
      ['dependency change', 'bun.lockb'],
    ]);
    expect(result.facts?.['changedFiles']).toBe(1);
  });
});

describe('test impact focus markers', () => {
  const focused = async (line: string) => {
    project.put('tests/a.test.ts', `${line}\n`);
    return rules(await collectTestImpact(context())).includes('focused test committed');
  };

  it('tells `fit(…)` from a method named fit (F3735)', async () => {
    project.put('README.md', 'x');
    project.commitAll();
    expect(await focused("it('x', () => { model.fit(x, y); });")).toBe(false);
    expect(await focused("fit('x', () => {});")).toBe(true);
  });

  it('flags `.only.each` (F3736)', async () => {
    project.put('README.md', 'x');
    project.commitAll();
    expect(await focused("it.only.each([1])('x', () => {});")).toBe(true);
    expect(await focused("test.describe.only('x', () => {});")).toBe(true);
    expect(await focused("it.each([1])('x', () => {});")).toBe(false);
  });
});

describe('workspace health', () => {
  const health = async (pkg: Record<string, unknown>) => {
    project.put('package.json', JSON.stringify({ name: 'root', ...pkg }));
    return rules(await collectWorkspaceHealth(context()));
  };

  it('does not look for another package’s script in this manifest (F3737)', async () => {
    const script = (go: string) => health({ scripts: { go } });
    expect(await script('cd web && npm run build')).toEqual([]);
    expect(await script('npm run build --prefix web')).toEqual([]);
    expect(await script('npm run build -w web')).toEqual([]);
    expect(await script('npm run nope && cd web && npm run build')).toEqual(['missing script']);
    expect(await script('npm run nope && echo -w')).toEqual(['missing script']);
  });

  it('resolves a workspace alias to the package it names (F3738)', async () => {
    project.put('packages/bar/package.json', '{"name":"@s/bar"}');
    const dependsOn = (spec: string) =>
      health({ workspaces: ['packages/*'], dependencies: { foo: spec } });
    expect(await dependsOn('workspace:@s/bar@*')).toEqual([]);
    expect(await dependsOn('workspace:packages/bar')).toEqual([]);
    expect(await dependsOn('workspace:@s/nope@*')).toEqual(['workspace resolution failure']);
    expect(await dependsOn('workspace:^1.0.0')).toEqual(['workspace resolution failure']);
  });
});
