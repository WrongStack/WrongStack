import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { projectRelativeStorageDirectory } from '../src/cli.js';

describe('projectRelativeStorageDirectory symmetric symlink resolution (F3159)', () => {
  it('accepts storage dirs inside a symlinked/junctioned project root while still rejecting escaping symlinks', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-mcp-sym-root-'));
    try {
      const realProj = path.join(root, 'real-proj');
      const outsideDir = path.join(root, 'outside');
      const linkProj = path.join(root, 'link-proj');
      fs.mkdirSync(realProj);
      fs.mkdirSync(outsideDir);
      fs.symlinkSync(realProj, linkProj, process.platform === 'win32' ? 'junction' : 'dir');
      fs.symlinkSync(
        outsideDir,
        path.join(realProj, 'escape-link'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );

      expect(projectRelativeStorageDirectory(linkProj, path.join(linkProj, '.sage'))).toBe('.sage');
      expect(projectRelativeStorageDirectory(linkProj, linkProj)).toBe('.');
      expect(() =>
        projectRelativeStorageDirectory(linkProj, path.join(linkProj, 'escape-link', 'sub')),
      ).toThrow(/must stay inside the project root/i);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
