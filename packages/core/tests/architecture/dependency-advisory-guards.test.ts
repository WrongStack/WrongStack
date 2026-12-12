import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { readBunLock } from '../../../../scripts/lib/read-bun-lock.mjs';

const root = path.resolve(import.meta.dirname, '../../../..');

describe('dependency advisory guards', () => {
  it('retains patched source-map-js and removes the sprintf-js chain without audit exemptions', async () => {
    const workspace = parse(await readFile(path.join(root, 'pnpm-workspace.yaml'), 'utf8'));
    const packageNames = Object.values(readBunLock(path.join(root, 'bun.lock')).packages).map(
      (pkg) => pkg[0],
    );
    const versions = packageNames.filter((name) => name.startsWith('source-map-js@'));
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) {
      const [major = 0, minor = 0, patch = 0] = version
        .slice('source-map-js@'.length)
        .split('.')
        .map(Number);
      expect(major > 1 || (major === 1 && (minor > 2 || (minor === 2 && patch >= 2)))).toBe(true);
    }
    expect(packageNames.some((name) => name.startsWith('sprintf-js@'))).toBe(false);
    for (const advisory of ['GHSA-68fv-2mgg-jv7q', 'GHSA-hp3w-g68c-fv3c']) {
      expect(workspace.auditConfig.ignoreGhsas).not.toContain(advisory);
    }
  });

  it('checks the installed downstream resolutions using metadata only', async () => {
    // jsdom 31 dropped css-tree, the old route to source-map-js; a fresh
    // isolated install no longer has it at all. Vite's postcss is the
    // installed consumer now, reached through each package's own links.
    const webui = createRequire(path.join(root, 'packages/webui/package.json'));
    const vite = webui.resolve('vite/package.json');
    const postcss = createRequire(vite).resolve('postcss/package.json');
    const sourceMap = createRequire(postcss).resolve('source-map-js/package.json');
    const installed = String(JSON.parse(await readFile(sourceMap, 'utf8')).version);
    const [major = 0, minor = 0, patch = 0] = installed.split('.').map(Number);
    expect(
      major > 1 || (major === 1 && (minor > 2 || (minor === 2 && patch >= 2))),
      `source-map-js ${installed} is older than the patched 1.2.2`,
    ).toBe(true);
  });
});
