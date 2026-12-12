import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { clearProjectPathCache, normalizeProjectPath } from '../src/paths.js';

describe('normalizeProjectPath symlink containment (F3154)', () => {
  it('rejects symlinks escaping projectRoot even when symlink basename matches projectRoot, and preserves in-project symlink paths', () => {
    const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-path-symlink-'));
    try {
      const projectRoot = path.join(ws, 'myproj');
      const outsideSecret = path.join(ws, 'secret.txt');
      fs.mkdirSync(projectRoot);
      fs.mkdirSync(path.join(projectRoot, 'dirA'));
      fs.mkdirSync(path.join(projectRoot, 'dirB'));
      fs.writeFileSync(outsideSecret, 'TOP_SECRET');
      fs.writeFileSync(path.join(projectRoot, 'dirB', 'target.ts'), 'export const t = 1;');
      fs.symlinkSync(outsideSecret, path.join(projectRoot, 'myproj'), 'file');
      fs.symlinkSync(
        path.join(projectRoot, 'dirB', 'target.ts'),
        path.join(projectRoot, 'dirA', 'alias.ts'),
        'file',
      );
      const symlinkRoot = path.join(ws, 'proj-link');
      fs.symlinkSync(projectRoot, symlinkRoot, 'dir');
      clearProjectPathCache();

      expect(() => normalizeProjectPath(projectRoot, 'myproj')).toThrow(
        /must stay inside the project root/i,
      );
      expect(normalizeProjectPath(symlinkRoot, symlinkRoot)).toBe('.');
      expect(normalizeProjectPath(projectRoot, 'dirA/alias.ts')).toBe('dirA/alias.ts');
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});
