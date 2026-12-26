import { expect, it } from 'vitest';

it('covers adapters: go, gradle, maven, cpp, dotnet, elixir, php, python, ruby, rust, swift edge cases', async () => {
  // 1. go adapter
  const { GoAdapter } = await import('../src/adapters/go.ts');
  const goAdapter = new GoAdapter();
  // Test missing go.mod read error
  const emptyGo = await goAdapter.inventory(
    {
      id: 'w-go',
      ecosystem: 'go',
      relativeRoot: 'nonexistent-dir-12345',
      manifests: ['go.mod'],
    } as never,
    {},
  );
  expect(emptyGo).toEqual([]);

  // Test parseGoReplacements multi-line and single-line + parseGoModuleName missing
  const fs = await import('node:fs');
  const path = await import('node:path');
  const os = await import('node:os');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techstack-test-'));
  try {
    const goModFile = path.join(tmpDir, 'go.mod');
    fs.writeFileSync(
      goModFile,
      [
        '// No module statement here',
        'require example.com/pkg v1.0.0',
        'replace (',
        '  example.com/pkg => ./local/pkg',
        ')',
        'replace example.com/gitpkg => git.com/remote/gitpkg v1.0.0',
      ].join('\n'),
    );
    const goDeps = await goAdapter.inventory(
      { id: 'w-go2', ecosystem: 'go', relativeRoot: tmpDir, manifests: ['go.mod'] } as never,
      { projectRoot: tmpDir },
    );
    expect(goDeps.length).toBeGreaterThan(0);
    expect(goDeps[0]?.status).toBe('local_path');

    // 2. gradle adapter: group + name version catalog
    const { GradleAdapter } = await import('../src/adapters/gradle.ts');
    const gradleAdapter = new GradleAdapter();
    const gradleDir = path.join(tmpDir, 'gradle');
    fs.mkdirSync(gradleDir, { recursive: true });
    const tomlPath = path.join(gradleDir, 'libs.versions.toml');
    fs.writeFileSync(
      tomlPath,
      [
        '[versions]',
        'myver = "1.2.3"',
        '[libraries]',
        'my-lib = { group = "com.example", name = "foo", version.ref = "myver" }',
      ].join('\n'),
    );
    const buildGradle = path.join(tmpDir, 'build.gradle');
    fs.writeFileSync(buildGradle, 'dependencies { implementation(libs.my.lib) }');
    const gradleDeps = await gradleAdapter.inventory(
      {
        id: 'w-gradle',
        ecosystem: 'gradle',
        relativeRoot: tmpDir,
        manifests: ['build.gradle'],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(gradleDeps.length).toBe(1);
    expect(gradleDeps[0]?.name).toBe('com.example:foo');

    // 3. maven adapter: scopes and read failure
    const { MavenAdapter } = await import('../src/adapters/maven.ts');
    const mavenAdapter = new MavenAdapter();
    const pomFile = path.join(tmpDir, 'pom.xml');
    fs.writeFileSync(
      pomFile,
      `<project>
            <dependencies>
              <dependency><groupId>g1</groupId><artifactId>a1</artifactId><version>1.0</version><scope>provided</scope></dependency>
              <dependency><groupId>g2</groupId><artifactId>a2</artifactId><version>1.0</version><scope>runtime</scope></dependency>
              <dependency><groupId>g3</groupId><artifactId>a3</artifactId><version>1.0</version><scope>compile</scope></dependency>
            </dependencies>
          </project>`,
    );
    const mavenDeps = await mavenAdapter.inventory(
      {
        id: 'w-mvn',
        ecosystem: 'maven',
        relativeRoot: tmpDir,
        manifests: [pomFile],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(mavenDeps.find((d) => d.name === 'g1:a1')?.scope).toBe('optional');
    expect(mavenDeps.find((d) => d.name === 'g2:a2')?.scope).toBe('runtime');

    // Read error for maven
    expect(
      await mavenAdapter.inventory(
        {
          id: 'w-mvn-bad',
          ecosystem: 'maven',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/pom.xml'],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);

    // 4. cpp adapter: conanfile with single part dependency, non-matching manifest
    const { CppAdapter } = await import('../src/adapters/cpp.ts');
    const cppAdapter = new CppAdapter();
    const conanPath = path.join(tmpDir, 'conanfile.txt');
    fs.writeFileSync(conanPath, '[requires]\nzlib\nfmt/8.0.1\n');
    const cmakePath = path.join(tmpDir, 'CMakeLists.txt');
    fs.writeFileSync(cmakePath, 'cmake_minimum_required(VERSION 3.10)');
    const cppDeps = await cppAdapter.inventory(
      {
        id: 'w-cpp',
        ecosystem: 'cpp',
        relativeRoot: tmpDir,
        manifests: [conanPath, cmakePath],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(cppDeps.some((d) => d.name === 'zlib')).toBe(true);

    // 5. dotnet adapter: read failure (directory named test.csproj makes readFile throw EISDIR)
    const { DotNetAdapter } = await import('../src/adapters/dotnet.ts');
    const dotnetAdapter = new DotNetAdapter();
    const csprojDir = path.join(tmpDir, 'test.csproj');
    fs.mkdirSync(csprojDir, { recursive: true });
    const emptyDotnet = await dotnetAdapter.inventory(
      {
        id: 'w-dotnet',
        ecosystem: 'dotnet',
        relativeRoot: tmpDir,
        manifests: [csprojDir],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(emptyDotnet).toEqual([]);

    // 6. elixir adapter: read failure
    const { ElixirAdapter } = await import('../src/adapters/elixir.ts');
    const elixirAdapter = new ElixirAdapter();
    expect(
      await elixirAdapter.inventory(
        {
          id: 'w-ex',
          ecosystem: 'elixir',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/mix.exs'],
          lockfiles: [],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);

    // 7. php adapter: read failure and corrupt json
    const { PhpAdapter } = await import('../src/adapters/php.ts');
    const phpAdapter = new PhpAdapter();
    expect(
      await phpAdapter.inventory(
        {
          id: 'w-php1',
          ecosystem: 'php',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/composer.json'],
          lockfiles: [],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);
    const badPhpComposer = path.join(tmpDir, 'composer.json');
    fs.writeFileSync(badPhpComposer, '{ corrupt json');
    expect(
      await phpAdapter.inventory(
        {
          id: 'w-php2',
          ecosystem: 'php',
          relativeRoot: tmpDir,
          manifests: [badPhpComposer],
          lockfiles: [],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);

    // 8. python adapter: parsePipfileLock and missing manifestEv fallback
    const { PythonAdapter } = await import('../src/adapters/python.ts');
    const pyAdapter = new PythonAdapter();
    const pipfileLock = path.join(tmpDir, 'Pipfile.lock');
    fs.writeFileSync(
      pipfileLock,
      JSON.stringify({
        default: { requests: { version: '==2.31.0' } },
        develop: { pytest: { version: '==8.0.0' } },
      }),
    );
    const reqFile = path.join(tmpDir, 'requirements.txt');
    fs.writeFileSync(reqFile, 'requests\npytest\n');
    const pyDeps = await pyAdapter.inventory(
      {
        id: 'w-py',
        ecosystem: 'python',
        relativeRoot: tmpDir,
        manifests: [reqFile],
        lockfiles: [pipfileLock],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(pyDeps.find((d) => d.name === 'requests')?.locked).toBe('2.31.0');

    // Pipfile only: manifestEv is undefined, triggering line 369 fallback
    const pipfileOnly = path.join(tmpDir, 'Pipfile');
    fs.writeFileSync(
      pipfileOnly,
      '[[source]]\nurl = "https://pypi.org/simple"\n\n[packages]\nflask = "*"\n',
    );
    fs.unlinkSync(reqFile);
    const pipfileOnlyDeps = await pyAdapter.inventory(
      {
        id: 'w-py-pipfile',
        ecosystem: 'python',
        relativeRoot: tmpDir,
        manifests: [pipfileOnly],
        lockfiles: [],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(pipfileOnlyDeps.find((d) => d.name === 'flask')?.evidence[0]?.source).toContain(
      'Pipfile',
    );

    // 9. ruby adapter: Gemfile read failure and specs block ending
    const { RubyAdapter } = await import('../src/adapters/ruby.ts');
    const rubyAdapter = new RubyAdapter();
    expect(
      await rubyAdapter.inventory(
        {
          id: 'w-rb',
          ecosystem: 'ruby',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/Gemfile'],
          lockfiles: [],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);
    const gemfile = path.join(tmpDir, 'Gemfile');
    fs.writeFileSync(gemfile, "gem 'pg', '~> 1.5'");
    const gemlock = path.join(tmpDir, 'Gemfile.lock');
    fs.writeFileSync(
      gemlock,
      ['GEM', '  specs:', '    pg (1.5.4)', 'PLATFORMS', '  ruby'].join('\n'),
    );
    const rbDeps = await rubyAdapter.inventory(
      {
        id: 'w-rb2',
        ecosystem: 'ruby',
        relativeRoot: tmpDir,
        manifests: [gemfile],
        lockfiles: [gemlock],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(rbDeps.find((d) => d.name === 'pg')?.locked).toBe('1.5.4');

    // 10. rust adapter: Cargo.toml read failure and build-dependencies
    const { RustAdapter } = await import('../src/adapters/rust.ts');
    const rustAdapter = new RustAdapter();
    expect(
      await rustAdapter.inventory(
        {
          id: 'w-rs',
          ecosystem: 'rust',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/Cargo.toml'],
          lockfiles: [],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);
    const cargoToml = path.join(tmpDir, 'Cargo.toml');
    fs.writeFileSync(cargoToml, '[build-dependencies]\ncc = "1.0"');
    const rustDeps = await rustAdapter.inventory(
      {
        id: 'w-rs-build',
        ecosystem: 'rust',
        relativeRoot: tmpDir,
        manifests: [cargoToml],
        lockfiles: [],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(rustDeps.find((d) => d.name === 'cc')?.scope).toBe('build');

    // 11. swift adapter: revision pin and transitive
    const { SwiftAdapter } = await import('../src/adapters/swift.ts');
    const swiftAdapter = new SwiftAdapter();
    const pkgResolved = path.join(tmpDir, 'Package.resolved');
    fs.writeFileSync(
      pkgResolved,
      JSON.stringify({
        version: 2,
        pins: [
          { identity: 'pin-direct', state: { revision: 'abc1234' } },
          { identity: 'pin-transitive', state: { version: '1.0.0' } },
        ],
      }),
    );
    const pkgSwift = path.join(tmpDir, 'Package.swift');
    fs.writeFileSync(
      pkgSwift,
      '// swift-tools-version: 5.9\nlet package = Package(dependencies: [\n  .package(url: "https://github.com/foo/pin-direct.git", from: "1.0.0"),\n  .package(path: "../local-pkg")\n])',
    );
    const swiftDeps = await swiftAdapter.inventory(
      {
        id: 'w-swift',
        ecosystem: 'swift',
        relativeRoot: tmpDir,
        manifests: [pkgSwift],
        lockfiles: [pkgResolved],
      } as never,
      { projectRoot: tmpDir, includeTransitive: true },
    );
    expect(
      swiftDeps.some(
        (d) => d.name === 'local-pkg' && d.sourceType === 'path' && d.status === 'local_path',
      ),
    ).toBe(true);
    expect(swiftDeps.some((d) => d.name === 'pin-direct' && d.locked === 'abc1234')).toBe(true);
    expect(swiftDeps.some((d) => d.name === 'pin-transitive' && d.scope === 'transitive')).toBe(
      true,
    );

    // 12. npm adapter: lockfile v2 packages entry without dependencies
    const { NpmAdapter } = await import('../src/adapters/npm.ts');
    const npmAdapter = new NpmAdapter();
    const npmPkgJson = path.join(tmpDir, 'package.json');
    fs.writeFileSync(npmPkgJson, JSON.stringify({ dependencies: { 'left-pad': '^1.0.0' } }));
    const npmLockJson = path.join(tmpDir, 'package-lock.json');
    fs.writeFileSync(
      npmLockJson,
      JSON.stringify({
        lockfileVersion: 2,
        packages: {
          'node_modules/left-pad': { version: '1.3.0' },
        },
      }),
    );
    const npmDeps = await npmAdapter.inventory(
      {
        id: 'w-npm',
        ecosystem: 'npm',
        relativeRoot: tmpDir,
        manifests: [npmPkgJson],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(npmDeps.find((d) => d.name === 'left-pad')?.locked).toBe('1.3.0');

    // 13. dart adapter: pubspec.yaml read failure and git/path dep
    const { DartAdapter } = await import('../src/adapters/dart.ts');
    const dartAdapter = new DartAdapter();
    expect(
      await dartAdapter.inventory(
        {
          id: 'w-dart-err',
          ecosystem: 'dart',
          relativeRoot: tmpDir,
          manifests: ['nonexistent/pubspec.yaml'],
        } as never,
        { projectRoot: tmpDir },
      ),
    ).toEqual([]);
    const dartPubspec = path.join(tmpDir, 'pubspec.yaml');
    fs.writeFileSync(
      dartPubspec,
      [
        'name: myapp',
        'dependencies:',
        '  local_pkg:',
        '    path: ../local',
        '  git_pkg:',
        '    git: https://github.com/foo/git_pkg.git',
      ].join('\n'),
    );
    const dartDeps = await dartAdapter.inventory(
      {
        id: 'w-dart',
        ecosystem: 'dart',
        relativeRoot: tmpDir,
        manifests: [dartPubspec],
      } as never,
      { projectRoot: tmpDir },
    );
    expect(dartDeps.find((d) => d.name === 'local_pkg')?.status).toBe('local_path');
    expect(dartDeps.find((d) => d.name === 'git_pkg')?.status).toBe('git_dependency');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
