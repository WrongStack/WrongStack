import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { upsertPlugin } from '../src/plugin-management/config.js';

describe('upsertPlugin preserves existing path and options (F3147)', () => {
  it('preserves path and options across disable, enable, and path updates', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'runtime-upsert-'));
    const configPath = join(dir, 'config.json');

    try {
      const initialConfig = {
        features: { plugins: true },
        plugins: [
          {
            name: 'acme-plugin',
            path: '/tmp/plugins/node_modules/acme-plugin',
            enabled: true,
            options: { endpoint: 'https://api.acme.test' },
          },
          { name: 'plain-plugin', enabled: false },
        ],
      };
      writeFileSync(configPath, JSON.stringify(initialConfig, null, 2));

      await upsertPlugin(
        'acme-plugin',
        { enabled: false },
        { config: initialConfig as never, configPath },
        'Disabled',
      );
      const afterDisable = JSON.parse(readFileSync(configPath, 'utf-8'));
      expect(afterDisable.plugins[0]).toEqual({
        name: 'acme-plugin',
        path: '/tmp/plugins/node_modules/acme-plugin',
        enabled: false,
        options: { endpoint: 'https://api.acme.test' },
      });

      await upsertPlugin(
        'acme-plugin',
        { enabled: true },
        { config: afterDisable as never, configPath },
        'Enabled',
      );
      const afterEnable = JSON.parse(readFileSync(configPath, 'utf-8'));
      expect(afterEnable.plugins[0]).toEqual({
        name: 'acme-plugin',
        path: '/tmp/plugins/node_modules/acme-plugin',
        enabled: true,
        options: { endpoint: 'https://api.acme.test' },
      });

      await upsertPlugin(
        'acme-plugin',
        { enabled: true, path: '/tmp/plugins/v2/acme-plugin' },
        { config: afterEnable as never, configPath },
        'Updated',
      );
      const afterPathUpdate = JSON.parse(readFileSync(configPath, 'utf-8'));
      expect(afterPathUpdate.plugins[0]).toEqual({
        name: 'acme-plugin',
        path: '/tmp/plugins/v2/acme-plugin',
        enabled: true,
        options: { endpoint: 'https://api.acme.test' },
      });

      await upsertPlugin(
        'plain-plugin',
        { enabled: true },
        { config: afterPathUpdate as never, configPath },
        'Enabled',
      );
      const afterPlainEnable = JSON.parse(readFileSync(configPath, 'utf-8'));
      expect(afterPlainEnable.plugins[1]).toBe('plain-plugin');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
