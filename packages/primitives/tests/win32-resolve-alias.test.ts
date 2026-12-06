import { delimiter, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Microsoft Store app-execution aliases (`pwsh.exe`, `python.exe`, ...) are
 * zero-byte reparse points: `lstat` sees a symlink, `readlink` names the real
 * executable, but `stat` on the alias itself fails with EACCES. These tests
 * drive `resolveWin32Command` against a virtual `node:fs` so every branch of the
 * alias fallback is covered without needing a Store app on the machine.
 */
type Entry =
  | { kind: 'file' }
  | { kind: 'dir' }
  | { kind: 'alias'; target: string }
  | { kind: 'denied' };

const vfs = vi.hoisted(() => ({ entries: new Map<string, unknown>(), calls: [] as string[] }));
const key = (p: string) => p.replace(/\//g, '\\').toLowerCase();
const entry = (p: string): Entry | undefined => vfs.entries.get(key(p)) as Entry | undefined;
const enoent = (p: string) => Object.assign(new Error(`ENOENT: ${p}`), { code: 'ENOENT' });
const eacces = (p: string) => Object.assign(new Error(`EACCES: ${p}`), { code: 'EACCES' });

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const lookup = (p: unknown): Entry => {
    const e = entry(String(p));
    if (!e) throw enoent(String(p));
    return e;
  };
  const patched = {
    ...actual,
    statSync(p: unknown) {
      vfs.calls.push(`stat:${String(p)}`);
      const e = lookup(p);
      // The alias and an unreadable file both fail `stat` the way the real
      // reparse point does.
      if (e.kind === 'alias' || e.kind === 'denied') throw eacces(String(p));
      return { isFile: () => e.kind === 'file', isDirectory: () => e.kind === 'dir' };
    },
    lstatSync(p: unknown) {
      vfs.calls.push(`lstat:${String(p)}`);
      const e = lookup(p);
      return {
        isFile: () => e.kind === 'file',
        isDirectory: () => e.kind === 'dir',
        isSymbolicLink: () => e.kind === 'alias',
      };
    },
    readlinkSync(p: unknown) {
      vfs.calls.push(`readlink:${String(p)}`);
      const e = lookup(p);
      if (e.kind !== 'alias') throw Object.assign(new Error('EINVAL'), { code: 'EINVAL' });
      return e.target;
    },
    accessSync(p: unknown) {
      vfs.calls.push(`access:${String(p)}`);
      lookup(p);
    },
  };
  return { ...patched, default: patched };
});

const { resolveWin32Command } = await import('../src/win32-resolve.js');

const STORE = 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps';
const REAL = 'C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.0.0_x64__8wekyb3d8bbwe';
const LATER = 'C:\\Tools';

const set = (p: string, e: Entry) => vfs.entries.set(key(p), e);

describe.skipIf(process.platform !== 'win32')(
  'resolveWin32Command: Store execution aliases',
  () => {
    beforeEach(() => {
      vfs.entries.clear();
      vfs.calls.length = 0;
      vi.stubEnv('PATH', [STORE, LATER].join(delimiter));
      vi.stubEnv('PATHEXT', '.EXE');
    });
    afterEach(() => vi.unstubAllEnvs());

    it('follows a stat-EACCES alias to the real executable', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: join(REAL, 'pwsh.exe') });
      set(join(REAL, 'pwsh.exe'), { kind: 'file' });

      expect(resolveWin32Command('pwsh')).toBe(join(REAL, 'pwsh.exe'));
    });

    it('resolves a relative link target against the alias directory', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: '..\\real\\pwsh.exe' });
      set(resolve(STORE, '..\\real\\pwsh.exe'), { kind: 'file' });

      expect(resolveWin32Command('pwsh')).toBe(resolve(STORE, '..\\real\\pwsh.exe'));
    });

    it('keeps searching PATH when the alias target is missing', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: join(REAL, 'pwsh.exe') });
      set(join(LATER, 'pwsh.exe'), { kind: 'file' });

      expect(resolveWin32Command('pwsh')).toBe(join(LATER, 'pwsh.exe'));
    });

    it('returns the bare command when a dangling alias is the only candidate', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: join(REAL, 'pwsh.exe') });

      expect(resolveWin32Command('pwsh')).toBe('pwsh');
    });

    it('rejects an alias that points at a directory', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: REAL });
      set(REAL, { kind: 'dir' });

      expect(resolveWin32Command('pwsh')).toBe('pwsh');
    });

    it('does not follow EACCES on a plain file that is not a link', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'denied' });

      expect(resolveWin32Command('pwsh')).toBe('pwsh');
      expect(vfs.calls.some((c) => c.startsWith('readlink:'))).toBe(false);
    });

    it('does not touch lstat or readlink for an ordinary executable', () => {
      set(join(STORE, 'pwsh.exe'), { kind: 'file' });

      expect(resolveWin32Command('pwsh')).toBe(join(STORE, 'pwsh.exe'));
      expect(vfs.calls.some((c) => c.startsWith('lstat:') || c.startsWith('readlink:'))).toBe(
        false,
      );
    });

    it('does not follow a link after a non-EACCES failure', () => {
      // Absent candidate => ENOENT, which must never trigger the alias path.
      expect(resolveWin32Command('pwsh')).toBe('pwsh');
      expect(vfs.calls.some((c) => c.startsWith('readlink:'))).toBe(false);
    });
  },
);
