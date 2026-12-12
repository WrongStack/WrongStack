import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isInsideProject, safePath } from '../src/runtime/sandbox.js';

describe('sandbox safePath / isInsideProject canonical parent for dangling symlinks (F3165)', () => {
  it('blocks dangling relative symlinks reached via an escaping parent symlink and resolves in-project ones canonically', () => {
    const base = realpathSync(mkdtempSync(join(tmpdir(), 'plugin-sdk-sandbox-')));
    try {
      const root = join(base, 'root');
      const outside = join(base, 'outside');
      const outsideSub = join(outside, 'sub');
      const insideA = join(root, 'a');
      const insideAB = join(insideA, 'b');
      mkdirSync(insideAB, { recursive: true });
      mkdirSync(outsideSub, { recursive: true });

      symlinkSync(
        outsideSub,
        join(root, 'link'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      symlinkSync('../escaped.txt', join(outsideSub, 'dangling'), 'file');
      expect(safePath('link/dangling', { projectRoot: root })).toBeNull();
      expect(isInsideProject('link/dangling', { projectRoot: root })).toBe(false);

      symlinkSync(
        insideAB,
        join(root, 'inlink'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
      symlinkSync('../new.txt', join(insideAB, 'dangling-in'), 'file');
      expect(safePath('inlink/dangling-in', { projectRoot: root })).toBe(join(insideA, 'new.txt'));

      writeFileSync(join(root, 'ok.txt'), 'ok');
      expect(safePath('ok.txt', { projectRoot: root })).toBe(join(root, 'ok.txt'));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
