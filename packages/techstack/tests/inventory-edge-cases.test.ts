import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { elixirAdapter } from '../src/adapters/elixir.js';
import { npmAdapter } from '../src/adapters/npm.js';
import { parseNpmLockVersions } from '../src/adapters/npm-lockfile-parse.js';
import { pythonAdapter } from '../src/adapters/python.js';
import { mapDetectedWorkspace } from '../src/discovery/workspace.js';

describe('techstack edge cases', () => {
  it('escapes regex metacharacters in extractTomlArray and strips line continuations in requirements.txt', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3551-test-'));
    try {
      writeFileSync(
        join(dir, 'pyproject.toml'),
        '[dependency-groups]\ntest-a = ["pytest"]\ntest.a = ["ruff"]\n',
        'utf8',
      );
      writeFileSync(
        join(dir, 'requirements.txt'),
        'django==4.2.0\\\n    --hash=sha256:abc\n',
        'utf8',
      );
      const inv = await pythonAdapter.inventory(
        {
          id: 'w1',
          relativeRoot: '.',
          ecosystem: 'python',
          manifests: ['pyproject.toml', 'requirements.txt'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        } as never,
        { projectRoot: dir } as never,
      );
      const names = (inv as Array<{ name: string; locked?: string }>).map((d) =>
        d.name.toLowerCase(),
      );
      expect(names).toContain('ruff');
      const django = (inv as Array<{ name: string; locked?: string }>).find(
        (d) => d.name.toLowerCase() === 'django',
      );
      expect(django?.locked).toBe('4.2.0');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips null entries in parseNpmLockVersions', () => {
    const res = parseNpmLockVersions(
      JSON.stringify({
        lockfileVersion: 2,
        packages: { 'node_modules/a': null, 'node_modules/lodash': { version: '4.17.20' } },
      }),
    );
    expect(res.versions.get('lodash')).toEqual(['4.17.20']);
  });

  it('strips trailing separators from projectRoot in mapDetectedWorkspace', () => {
    const ws = mapDetectedWorkspace(
      {
        id: 'ws-1',
        root: 'D:\\repo\\apps\\web',
        language: 'typescript',
        manifests: [],
        evidence: [],
        confidence: 1,
      },
      'D:\\repo\\',
    );
    expect(ws?.relativeRoot).toBe('apps\\web');
  });

  it('skips non-string dependency specs in npmAdapter', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3558-test-'));
    try {
      writeFileSync(
        join(dir, 'package.json'),
        JSON.stringify({ dependencies: { bad: null, good: '^1.0.0' } }),
        'utf8',
      );
      const inv = await npmAdapter.inventory(
        {
          id: 'w1',
          relativeRoot: '.',
          ecosystem: 'npm',
          manifests: ['package.json'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        } as never,
        { projectRoot: dir } as never,
      );
      const names = (inv as Array<{ name: string }>).map((d) => d.name);
      expect(names).not.toContain('bad');
      expect(names).toContain('good');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restricts parseMixExsDeps to the deps block', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3562-test-'));
    try {
      writeFileSync(
        join(dir, 'mix.exs'),
        'def application, do: [extra_applications: [{:logger, :optional}]]\ndefp deps, do: [{:phoenix, "~> 1.7", only: [:dev, :test]}] ++ [{:jason, "~> 1.4"}]\ndefp test_deps do\n  [{:mox, "~> 1.0"}]\nend\ndef other, do: [{:not_a_dep, 1}]\n',
        'utf8',
      );
      const inv = await elixirAdapter.inventory(
        {
          id: 'w1',
          relativeRoot: '.',
          ecosystem: 'elixir',
          manifests: ['mix.exs'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        } as never,
        { projectRoot: dir } as never,
      );
      const names = (inv as Array<{ name: string }>).map((d) => d.name);
      expect(names.sort()).toEqual(['jason', 'mox', 'phoenix']);
      writeFileSync(
        join(dir, 'mix.exs'),
        'def project, do: [app: :x, deps: [{:plug, "~> 1.0", only: [:dev]}, {:cowboy, "~> 2.0"}]]\n',
      );
      const inline = await elixirAdapter.inventory(
        {
          id: 'w1',
          relativeRoot: '.',
          ecosystem: 'elixir',
          manifests: ['mix.exs'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        } as never,
        { projectRoot: dir } as never,
      );
      expect((inline as Array<{ name: string }>).map((d) => d.name)).toEqual(['plug', 'cowboy']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
