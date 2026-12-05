import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveWin32Command } from '../src/win32-resolve.js';

afterEach(() => vi.unstubAllEnvs());

it.skipIf(process.platform !== 'win32')(
  'ignores directories named like executable PATH entries',
  () => {
    const root = mkdtempSync(join(tmpdir(), 'win32-resolve-'));
    try {
      const first = join(root, 'first');
      const second = join(root, 'second');
      mkdirSync(join(first, 'mytool.cmd'), { recursive: true });
      mkdirSync(join(first, 'directory-only.cmd'));
      mkdirSync(second);
      const control = join(first, 'control.cmd');
      const actual = join(second, 'mytool.cmd');
      writeFileSync(control, '@echo off');
      writeFileSync(actual, '@echo off');
      vi.stubEnv('PATH', [first, second].join(delimiter));
      vi.stubEnv('PATHEXT', '.CMD');

      expect(resolveWin32Command('control')).toBe(control);
      expect.soft(resolveWin32Command('mytool')).toBe(actual);
      expect(resolveWin32Command('directory-only')).toBe('directory-only');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
