import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `resolvePowerShell('pwsh')` must return the installed PowerShell 7 even when
 * the only `pwsh.exe` on PATH is a Microsoft Store app-execution alias: a
 * zero-byte reparse point whose `stat` fails with EACCES. A regression here is
 * silent — the resolver falls back to Windows PowerShell 5.1 — so it is pinned
 * against a virtual `node:fs` rather than the host's real Store install.
 */
type Entry = { kind: 'file' } | { kind: 'alias'; target: string };

const vfs = vi.hoisted(() => ({ entries: new Map<string, unknown>() }));
const key = (p: string) => p.replace(/\//g, '\\').toLowerCase();
const entry = (p: unknown) => vfs.entries.get(key(String(p))) as Entry | undefined;
const fail = (code: string, p: unknown) => Object.assign(new Error(`${code}: ${p}`), { code });

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const need = (p: unknown): Entry => {
    const e = entry(p);
    if (!e) throw fail('ENOENT', p);
    return e;
  };
  const patched = {
    ...actual,
    statSync(p: unknown) {
      const e = need(p);
      if (e.kind === 'alias') throw fail('EACCES', p);
      return { isFile: () => true, isDirectory: () => false };
    },
    lstatSync(p: unknown) {
      const e = need(p);
      return {
        isFile: () => e.kind === 'file',
        isDirectory: () => false,
        isSymbolicLink: () => e.kind === 'alias',
      };
    },
    readlinkSync(p: unknown) {
      const e = need(p);
      if (e.kind !== 'alias') throw fail('EINVAL', p);
      return e.target;
    },
    accessSync(p: unknown) {
      need(p);
    },
  };
  return { ...patched, default: patched };
});

const { resolvePowerShell } = await import('../src/_win32-resolve.js');

const STORE = 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps';
const REAL_PWSH = 'C:\\Program Files\\WindowsApps\\Microsoft.PowerShell_7.7.0.0_x64__x\\pwsh.exe';
const SYSTEM32 = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0';
const set = (p: string, e: Entry) => vfs.entries.set(key(p), e);

describe.skipIf(process.platform !== 'win32')('resolvePowerShell with a Store pwsh alias', () => {
  beforeEach(() => {
    vfs.entries.clear();
    vi.stubEnv('PATH', [STORE, SYSTEM32].join(delimiter));
    vi.stubEnv('PATHEXT', '.EXE');
    set(join(SYSTEM32, 'powershell.exe'), { kind: 'file' });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('prefers the real PowerShell 7 behind the alias over Windows PowerShell', () => {
    set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: REAL_PWSH });
    set(REAL_PWSH, { kind: 'file' });

    expect(resolvePowerShell('pwsh')).toBe(REAL_PWSH);
  });

  it('falls back to Windows PowerShell only when the alias is dangling', () => {
    set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: REAL_PWSH });

    expect(resolvePowerShell('pwsh')).toBe(join(SYSTEM32, 'powershell.exe'));
  });

  it('still resolves a plain pwsh.exe file unchanged', () => {
    set(join(STORE, 'pwsh.exe'), { kind: 'file' });

    expect(resolvePowerShell('pwsh')).toBe(join(STORE, 'pwsh.exe'));
  });

  it('keeps resolving powershell to Windows PowerShell', () => {
    set(join(STORE, 'pwsh.exe'), { kind: 'alias', target: REAL_PWSH });
    set(REAL_PWSH, { kind: 'file' });

    expect(resolvePowerShell('powershell')).toBe(join(SYSTEM32, 'powershell.exe'));
  });
});
