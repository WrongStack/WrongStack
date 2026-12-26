/**
 * Owner-only writes on Windows used to spawn `icacls` for EVERY file (~39 ms
 * vs ~3 ms per write). An eligible `.wrongstack` leaf directory is now given an
 * inheritable owner-only ACL once per directory identity, BEFORE the temp file
 * is created, and later writes there skip the per-file call. Anything else —
 * a directory with subdirectories or >200 entries, a non-.wrongstack path, a
 * failed hardening — keeps per-file icacls. icacls is stubbed through the
 * `_filePermOps` seam so this runs on every platform. (Re-hardening a
 * recreated directory is verified on real Windows in the audit scripts: POSIX
 * reuses inodes, so it cannot be asserted portably here.)
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPersistencePrimitives } from '../src/atomic-write.js';
import { _filePermOps } from '../src/file-permissions.js';

const original = { ..._filePermOps };
let base: string;
let calls: string[][];
let failDirHardening = false;
/** Accounts that `icacls <dir>` lists beside the owner. */
let otherEntries: string[] = [];

beforeEach(async () => {
  base = await fs.mkdtemp(path.join(os.tmpdir(), 'owner-only-dir-'));
  calls = [];
  failDirHardening = false;
  otherEntries = [];
  _filePermOps.platform = 'win32';
  _filePermOps.userInfo = (() => ({ username: 'tester' })) as unknown as typeof os.userInfo;
  _filePermOps.execFileAsync = async (_file, args) => {
    if (args.length === 1) {
      const entries = ['PC\\tester:(OI)(CI)(F)', ...otherEntries];
      return { stdout: `${args[0]} ${entries.join('\r\n   ')}\r\n\r\n1 file\r\n`, stderr: '' };
    }
    calls.push([...args]);
    if (failDirHardening && args.some((arg) => arg.includes('(OI)(CI)'))) {
      throw new Error('icacls: access denied');
    }
    return { stdout: '', stderr: '' };
  };
});

afterEach(async () => {
  Object.assign(_filePermOps, original);
  await fs.rm(base, { recursive: true, force: true });
});

const dirCalls = () => calls.filter((args) => args.some((arg) => arg.includes('(OI)(CI)')));
const fileCalls = () => calls.filter((args) => !args.some((arg) => arg.includes('(OI)(CI)')));

async function writeMany(dir: string, count: number, mode = 0o600) {
  const primitives = createPersistencePrimitives();
  await fs.mkdir(dir, { recursive: true });
  for (let i = 0; i < count; i++) {
    await primitives.atomicWrite(path.join(dir, `f${i}.json`), '{}', { mode });
  }
}

describe('a single owner-only file', () => {
  it('is restricted by one icacls call, and a failure reaches the caller', async () => {
    const { atomicWrite } = createPersistencePrimitives();
    const file = path.join(base, 'server.json');
    const warnings: string[] = [];
    const opts = { mode: 0o600, onPermissionWarning: (text: string) => void warnings.push(text) };
    await atomicWrite(file, '{}', opts);
    expect(fileCalls()).toEqual([
      [file, '/inheritance:r', '/grant:r', expect.stringMatching(/:\(F\)$/)],
    ]);
    expect(warnings).toEqual([]);

    _filePermOps.execFileAsync = async () => {
      throw new Error('icacls: access denied');
    };
    await atomicWrite(file, '{"next":1}', opts);
    expect(await fs.readFile(file, 'utf8')).toBe('{"next":1}');
    expect(warnings).toEqual([expect.stringContaining('access denied')]);
  });
});

describe.runIf(process.platform === 'win32')('owner-only files on real Windows', () => {
  it('do not inherit access that the directory grants to another account', async () => {
    Object.assign(_filePermOps, original);
    const icacls = (...args: string[]) =>
      execFileSync('icacls', args, { encoding: 'utf8', windowsHide: true });
    const dir = path.join(base, '.wrongstack', 'index');
    await fs.mkdir(dir, { recursive: true });
    // S-1-5-32-545: the local Users group, by SID because its name is localized.
    icacls(dir, '/grant', '*S-1-5-32-545:(OI)(CI)(RX)');
    const file = path.join(dir, 'server.json');
    await createPersistencePrimitives().atomicWrite(file, '{}', { mode: 0o600 });
    const entries = icacls(file).slice(file.length).match(/\S:\(/g);
    expect(entries).toHaveLength(1);
  }, 30_000);
});

describe('owner-only directory cache', () => {
  it('keeps per-file icacls when the directory lists another account', async () => {
    otherEntries = ['PC\\Sandbox:(OI)(CI)(RX)'];
    await writeMany(path.join(base, '.wrongstack', 'store'), 3);
    expect(dirCalls()).toHaveLength(1);
    expect(fileCalls()).toHaveLength(3);
  });

  it('hardens an eligible .wrongstack leaf once and skips per-file icacls', async () => {
    await writeMany(path.join(base, '.wrongstack', 'store'), 5);
    expect(dirCalls()).toHaveLength(1);
    expect(fileCalls()).toHaveLength(0);
  });

  it('applies the same cache to the streaming writer', async () => {
    const dir = path.join(base, '.wrongstack', 'stream');
    await fs.mkdir(dir, { recursive: true });
    const primitives = createPersistencePrimitives();
    for (const name of ['a.log', 'b.log']) {
      await primitives.atomicReplaceWithWriter(
        path.join(dir, name),
        async (handle) => {
          await handle.writeFile('line\n');
        },
        { mode: 0o600 },
      );
    }
    expect(dirCalls()).toHaveLength(1);
    expect(fileCalls()).toHaveLength(0);
  });

  it('never hardens directories off Windows', async () => {
    _filePermOps.platform = 'linux';
    await writeMany(path.join(base, '.wrongstack', 'posix'), 2);
    expect(calls).toHaveLength(0);
  });

  it('keeps per-file icacls for a directory with subdirectories', async () => {
    const dir = path.join(base, '.wrongstack', 'nested');
    await fs.mkdir(path.join(dir, 'sub'), { recursive: true });
    await writeMany(dir, 3);
    expect(dirCalls()).toHaveLength(0);
    expect(fileCalls()).toHaveLength(3);
  });

  it('keeps per-file icacls outside .wrongstack and for non-secret modes', async () => {
    await writeMany(path.join(base, 'plain'), 3);
    expect(dirCalls()).toHaveLength(0);
    expect(fileCalls()).toHaveLength(3);
    calls = [];
    await writeMany(path.join(base, '.wrongstack', 'public'), 3, 0o644);
    expect(calls).toHaveLength(0);
  });

  it('keeps per-file icacls for a directory with more than 200 entries', async () => {
    const dir = path.join(base, '.wrongstack', 'big');
    await fs.mkdir(dir, { recursive: true });
    await Promise.all(
      Array.from({ length: 201 }, (_, i) => fs.writeFile(path.join(dir, `x${i}`), '')),
    );
    await writeMany(dir, 2);
    expect(dirCalls()).toHaveLength(0);
    expect(fileCalls()).toHaveLength(2);
  });

  it('falls back to per-file icacls when hardening the directory fails', async () => {
    failDirHardening = true;
    await writeMany(path.join(base, '.wrongstack', 'denied'), 3);
    expect(dirCalls()).toHaveLength(1);
    expect(fileCalls()).toHaveLength(3);
  });
});
