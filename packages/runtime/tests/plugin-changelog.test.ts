import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  extractChangelogHighlights,
  installPluginPackage,
  readPluginChangelogSummary,
  resolvePluginChangelogPath,
  runPluginManagementCommand,
} from '../src/plugin-management.js';

const SAMPLE_CHANGELOG = `# Changelog

## [1.3.0] - 2026-12-01
- Added streaming tool progress
- Improved error diagnostics

## [1.2.0] - 2026-11-15
- Added OAuth refresh support

## [1.1.0] - 2026-10-01
- Initial release
`;

describe('plugin changelog reader', () => {
  let tmp: string;

  beforeEach(async () => {
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'wstack-plugin-changelog-'));
  });

  afterEach(async () => {
    await fs.rm(tmp, { recursive: true, force: true });
  });

  it('extracts latest section by default, upgrade diff with fromVersion, and clamps maxLines', () => {
    const latest = extractChangelogHighlights(SAMPLE_CHANGELOG);
    expect(latest).toContain('## [1.3.0]');
    expect(latest).toContain('streaming tool progress');
    expect(latest).not.toContain('## [1.2.0]');

    const diff = extractChangelogHighlights(SAMPLE_CHANGELOG, { fromVersion: '1.1.0' });
    expect(diff).toContain('## [1.3.0]');
    expect(diff).toContain('## [1.2.0]');
    expect(diff).not.toContain('## [1.1.0]');

    const clamped = extractChangelogHighlights(SAMPLE_CHANGELOG, { all: true, maxLines: 3 });
    expect(clamped).toContain('… (+');
  });

  it('resolves wrongstack.changelogPath, pi.changelogPath, and standard CHANGELOG.md', async () => {
    const pkgWs = path.join(tmp, 'ws-pkg');
    await fs.mkdir(path.join(pkgWs, 'docs'), { recursive: true });
    await fs.writeFile(
      path.join(pkgWs, 'package.json'),
      JSON.stringify({
        name: 'ws-pkg',
        version: '2.0.0',
        wrongstack: { changelogPath: 'docs/NOTES.md' },
      }),
    );
    await fs.writeFile(
      path.join(pkgWs, 'docs', 'NOTES.md'),
      '## 2.0.0\n- Custom wrongstack path\n',
    );
    const wsRes = await resolvePluginChangelogPath(pkgWs);
    expect(wsRes?.source).toBe('wrongstack');

    const pkgPi = path.join(tmp, 'pi-pkg');
    await fs.mkdir(pkgPi, { recursive: true });
    await fs.writeFile(
      path.join(pkgPi, 'package.json'),
      JSON.stringify({ name: 'pi-pkg', version: '1.5.0', pi: { changelogPath: 'CHANGES_PI.md' } }),
    );
    await fs.writeFile(path.join(pkgPi, 'CHANGES_PI.md'), '## 1.5.0\n- Pi compat\n');
    const piRes = await readPluginChangelogSummary(pkgPi);
    expect(piRes?.source).toBe('pi');
    expect(piRes?.excerpt).toContain('Pi compat');
  });

  it('rejects changelogPath escaping the package directory', async () => {
    const secretFile = path.join(tmp, 'outside.md');
    await fs.writeFile(secretFile, '## 9.9.9\n- SECRET\n');
    const pkg = path.join(tmp, 'evil-pkg');
    await fs.mkdir(pkg, { recursive: true });
    await fs.writeFile(
      path.join(pkg, 'package.json'),
      JSON.stringify({
        name: 'evil-pkg',
        version: '1.0.0',
        pi: { changelogPath: '../outside.md' },
      }),
    );
    const res = await resolvePluginChangelogPath(pkg);
    expect(res).toBeUndefined();
  });

  it('surfaces upgrade changelog diff during installPluginPackage', async () => {
    const globalRoot = path.join(tmp, 'global');
    const configPath = path.join(tmp, 'config.json');
    await fs.writeFile(configPath, '{}\n');
    const pkgDir = path.join(globalRoot, 'plugins', 'node_modules', 'demo-plugin');
    await fs.mkdir(pkgDir, { recursive: true });
    await fs.writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'demo-plugin', version: '1.1.0' }),
    );

    const res = await installPluginPackage(
      'demo-plugin@1.3.0',
      ['add', 'demo-plugin@1.3.0', '--install'],
      {
        config: {} as Config,
        configPath,
        globalRoot,
        runPackageManager: async () => {
          await fs.writeFile(
            path.join(pkgDir, 'package.json'),
            JSON.stringify({ name: 'demo-plugin', version: '1.3.0' }),
          );
          await fs.writeFile(path.join(pkgDir, 'CHANGELOG.md'), SAMPLE_CHANGELOG);
          return { code: 0, stdout: 'ok', stderr: '' };
        },
      },
    );

    expect(res.code).toBe(0);
    expect(res.message).toContain('Updated');
    expect(res.message).toContain('Changelog (1.1.0 -> 1.3.0):');
    expect(res.message).toContain('## [1.3.0]');
    expect(res.message).toContain('## [1.2.0]');
    expect(res.message).not.toContain('## [1.1.0]');
  });

  it('supports `wstack plugin changelog <spec> --from <version>`', async () => {
    const globalRoot = path.join(tmp, 'global');
    const configPath = path.join(tmp, 'config.json');
    const pkgDir = path.join(globalRoot, 'plugins', 'node_modules', 'demo-plugin');
    await fs.mkdir(pkgDir, { recursive: true });
    await fs.writeFile(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'demo-plugin', version: '1.3.0' }),
    );
    await fs.writeFile(path.join(pkgDir, 'CHANGELOG.md'), SAMPLE_CHANGELOG);

    const res = await runPluginManagementCommand(['changelog', 'demo-plugin', '--from', '1.2.0'], {
      config: {} as Config,
      configPath,
      globalRoot,
    });
    expect(res.code).toBe(0);
    expect(res.message).toContain('demo-plugin (1.2.0 -> 1.3.0)');
    expect(res.message).toContain('## [1.3.0]');
    expect(res.message).not.toContain('## [1.2.0]');
  });

  it('updates all managed plugins via `wstack plugin update --all` with changelog diffs and preserves disabled state', async () => {
    const globalRoot = path.join(tmp, 'global');
    const configPath = path.join(tmp, 'config.json');
    const pkgA = path.join(globalRoot, 'plugins', 'node_modules', 'alpha-plugin');
    const pkgB = path.join(globalRoot, 'plugins', 'node_modules', 'beta-plugin');
    await fs.mkdir(pkgA, { recursive: true });
    await fs.mkdir(pkgB, { recursive: true });
    await fs.writeFile(
      path.join(pkgA, 'package.json'),
      JSON.stringify({ name: 'alpha-plugin', version: '1.1.0' }),
    );
    await fs.writeFile(
      path.join(pkgB, 'package.json'),
      JSON.stringify({ name: 'beta-plugin', version: '2.0.0' }),
    );
    const config = {
      plugins: [
        { name: 'alpha-plugin', path: pkgA, enabled: false },
        { name: 'beta-plugin', path: pkgB, enabled: true },
      ],
    } as unknown as Config;
    await fs.writeFile(configPath, `${JSON.stringify(config, null, 2)}\n`);

    const res = await runPluginManagementCommand(['update', '--all'], {
      config,
      configPath,
      globalRoot,
      runPackageManager: async (_pm, pmArgs) => {
        if (pmArgs.some((a) => a.startsWith('alpha-plugin'))) {
          await fs.writeFile(
            path.join(pkgA, 'package.json'),
            JSON.stringify({ name: 'alpha-plugin', version: '1.3.0' }),
          );
          await fs.writeFile(path.join(pkgA, 'CHANGELOG.md'), SAMPLE_CHANGELOG);
        }
        return { code: 0, stdout: 'ok', stderr: '' };
      },
    });

    expect(res.code).toBe(0);
    expect(res.message).toContain('Updated alpha-plugin (1.1.0 -> 1.3.0)');
    expect(res.message).toContain('## [1.3.0]');
    expect(res.message).toContain('beta-plugin (2.0.0): already up to date.');

    const saved = JSON.parse(await fs.readFile(configPath, 'utf8')) as {
      plugins: Array<{ name: string; enabled: boolean }>;
    };
    const savedAlpha = saved.plugins.find((p) => p.name === 'alpha-plugin');
    expect(savedAlpha?.enabled).toBe(false);
  });

  it('reports cleanly when no managed plugins are installed for `wstack plugin update`', async () => {
    const res = await runPluginManagementCommand(['update'], {
      config: { plugins: [] } as unknown as Config,
      configPath: path.join(tmp, 'config.json'),
      globalRoot: path.join(tmp, 'global'),
    });
    expect(res.code).toBe(0);
    expect(res.message).toContain('No package-manager-installed plugins found');
  });
});
