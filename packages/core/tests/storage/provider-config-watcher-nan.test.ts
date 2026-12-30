import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DefaultSecretVault } from '../../src/security/secret-vault.js';
import { watchProviderConfig } from '../../src/storage/provider-config-watcher.js';

describe('watchProviderConfig debounceMs validation (F71)', () => {
  it('sanitizes NaN/non-finite debounceMs and does not fire before valid debounce window', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-f71-'));
    try {
      const cfgPath = path.join(tmpDir, 'config.json');
      await fs.writeFile(cfgPath, JSON.stringify({ providers: {} }), 'utf8');

      let fires = 0;
      const watcher = watchProviderConfig(
        cfgPath,
        new DefaultSecretVault({ keyFile: path.join(tmpDir, '.key') }),
        () => {
          fires += 1;
        },
        { debounceMs: Number.NaN },
      );

      // Modify config file; with fallback debounceMs (200ms) it must not fire within 25ms.
      await fs.writeFile(
        cfgPath,
        JSON.stringify({ providers: { openai: { apiKey: 'k' } } }),
        'utf8',
      );
      await new Promise((r) => setTimeout(r, 25));
      expect(fires).toBe(0);

      watcher.close();
      await new Promise((r) => setTimeout(r, 250));
      expect(fires).toBe(0);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('closes cleanly when target directory does not exist', async () => {
    const missingPath = path.join(os.tmpdir(), `ws-f71-missing-${Date.now()}`, 'config.json');
    const warnings: string[] = [];
    const vault = new DefaultSecretVault({ keyFile: path.join(path.dirname(missingPath), '.key') });
    const watcher = watchProviderConfig(missingPath, vault, () => {}, {
      warn: (m) => warnings.push(m),
    });
    expect(warnings.length).toBeGreaterThan(0);
    // Repeated close must be a safe no-op.
    expect(() => watcher.close()).not.toThrow();
  });
});
