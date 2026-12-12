import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CppAdapter } from '../../src/adapters/cpp.js';
import { DartAdapter } from '../../src/adapters/dart.js';
import { ElixirAdapter } from '../../src/adapters/elixir.js';
import { PhpAdapter } from '../../src/adapters/php.js';
import { SwiftAdapter } from '../../src/adapters/swift.js';

describe('techstack adapters resolve relative manifest/lockfile paths against workspaceRoot (F3162)', () => {
  it('resolves relative manifests and lockfiles under options.projectRoot for Elixir, PHP, Dart, Swift, and C++', async () => {
    const projectRoot = mkdtempSync(join(tmpdir(), 'ts-relative-paths-'));
    try {
      const wsDir = join(projectRoot, 'apps', 'api');
      mkdirSync(wsDir, { recursive: true });

      writeFileSync(join(wsDir, 'mix.exs'), 'defp deps do\n  [{:phoenix, "~> 1.7.0"}]\nend\n');
      writeFileSync(
        join(wsDir, 'mix.lock'),
        '%{\n  "phoenix": {:hex, :phoenix, "1.7.14", "h1", [:mix], [], "hexpm", "h2"}\n}\n',
      );
      writeFileSync(
        join(wsDir, 'composer.json'),
        JSON.stringify({ require: { 'monolog/monolog': '^3.0' } }),
      );
      writeFileSync(join(wsDir, 'pubspec.yaml'), 'name: app\ndependencies:\n  http: ^1.2.0\n');
      writeFileSync(
        join(wsDir, 'Package.swift'),
        'dependencies: [\n  .package(url: "https://github.com/apple/swift-log.git", from: "1.5.0")\n]\n',
      );
      writeFileSync(join(wsDir, 'vcpkg.json'), JSON.stringify({ dependencies: ['fmt'] }));

      const ex = await new ElixirAdapter().inventory(
        {
          id: 'ex',
          relativeRoot: 'apps/api',
          ecosystem: 'elixir',
          manifests: ['mix.exs'],
          lockfiles: ['mix.lock'],
          confidence: 1,
          coverage: 'partial',
        },
        { projectRoot },
      );
      expect(ex).toHaveLength(1);
      expect(ex[0]?.locked).toBe('1.7.14');

      const php = await new PhpAdapter().inventory(
        {
          id: 'php',
          relativeRoot: 'apps/api',
          ecosystem: 'php',
          manifests: ['composer.json'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        },
        { projectRoot },
      );
      expect(php).toHaveLength(1);

      const dart = await new DartAdapter().inventory(
        {
          id: 'dart',
          relativeRoot: 'apps/api',
          ecosystem: 'dart',
          manifests: ['pubspec.yaml'],
          lockfiles: [],
          confidence: 1,
          coverage: 'full',
        },
        { projectRoot },
      );
      expect(dart).toHaveLength(1);

      const swift = await new SwiftAdapter().inventory(
        {
          id: 'swift',
          relativeRoot: 'apps/api',
          ecosystem: 'swift',
          manifests: ['Package.swift'],
          lockfiles: [],
          confidence: 1,
          coverage: 'partial',
        },
        { projectRoot },
      );
      expect(swift).toHaveLength(1);

      const cpp = await new CppAdapter().inventory(
        {
          id: 'cpp',
          relativeRoot: 'apps/api',
          ecosystem: 'cpp',
          manifests: ['vcpkg.json'],
          lockfiles: [],
          confidence: 1,
          coverage: 'unsupported',
        },
        { projectRoot },
      );
      expect(cpp).toHaveLength(1);
    } finally {
      rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
