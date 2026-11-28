/** Regression FIX27: credential denylist must see through symlink aliases. */
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { forbiddenUpgradeTarget } from '../src/dependency-upgrade-sandbox/index.js';

describe('dependency-upgrade credential guard', () => {
  it('denies an alias to .env', () => {
    const root = mkdtempSync(join(tmpdir(), 'upgrade-alias-'));
    try {
      writeFileSync(join(root, '.env'), 'SECRET=x');
      symlinkSync(join(root, '.env'), join(root, 'alias'));
      expect(forbiddenUpgradeTarget('alias', root)).toBe(true);
      expect(forbiddenUpgradeTarget('package.json', root)).toBe(false);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
