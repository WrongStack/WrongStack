import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { updatePluginPackages } from '../src/plugin-management/package-install.js';

describe('Round 6 runtime audit regression (F3444)', () => {
  it('rejects cross-drive and parent-escaping paths in managed plugin ownership check', async () => {
    const root = mkdtempSync(join(tmpdir(), 'ws-f3444-test-'));
    try {
      const inv1: string[][] = [];
      await updatePluginPackages(['--all'], {
        globalRoot: root,
        config: { plugins: [{ name: 'ext-outside', path: 'D:/outside/pkg' }] },
        runPackageManager: async (args: string[]) => {
          inv1.push(args);
          return { code: 0, stdout: '', stderr: '' };
        },
        writeConfig: async () => {},
      } as never);
      expect(inv1).toHaveLength(0);

      const inv2: string[][] = [];
      await updatePluginPackages(['--all'], {
        globalRoot: root,
        config: { plugins: [{ name: 'ext-sibling', path: join(root, '..', 'outside-pkg') }] },
        runPackageManager: async (args: string[]) => {
          inv2.push(args);
          return { code: 0, stdout: '', stderr: '' };
        },
        writeConfig: async () => {},
      } as never);
      expect(inv2).toHaveLength(0);

      const inv3: string[][] = [];
      await updatePluginPackages(['--all'], {
        globalRoot: root,
        config: {
          plugins: [
            { name: 'managed-pkg', path: join(root, 'plugins', 'node_modules', 'managed-pkg') },
          ],
        },
        runPackageManager: async (args: string[]) => {
          inv3.push(args);
          return { code: 0, stdout: '', stderr: '' };
        },
        writeConfig: async () => {},
      } as never);
      expect(inv3).toHaveLength(1);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
