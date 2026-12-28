import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { releaseCacheFile } from '../src/remote/remote-session.js';
import { runRemoteCommand } from '../src/subcommands/handlers/remote.js';

const BUILD = 'the whole release build';
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const ASSET = 'wrongstack-linux-x64';
const seen = vi.hoisted(() => ({ uploaded: '', root: '', attested: true }));
const download = vi.hoisted(() => vi.fn());

vi.mock('@wrongstack/core/utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@wrongstack/core/utils')>()),
  wstackGlobalRoot: () => seen.root,
}));
vi.mock('../src/release-asset-download.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/release-asset-download.js')>()),
  downloadReleaseAsset: async () => Buffer.from(`${sha(BUILD)}  ${ASSET}\n`),
  downloadReleaseAssetToFile: download,
}));
vi.mock('../src/release-attestation.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/release-attestation.js')>()),
  verifyReleaseAttestation: async () => {
    if (!seen.attested) throw new Error('GitHub attestations API responded 502');
  },
}));
vi.mock('../src/standalone-update.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/standalone-update.js')>()),
  findStandaloneRelease: async () => ({
    version: '9.9.9',
    assetName: ASSET,
    asset: { name: ASSET, browser_download_url: 'x' },
    sums: { name: 'SHA256SUMS', browser_download_url: 'y' },
  }),
}));
vi.mock('../src/remote/remote-session.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/remote/remote-session.js')>()),
  runRemoteSession: async (opts: {
    resolveBinary: (target: string, installed: string[]) => Promise<{ file: string }>;
  }) => {
    seen.uploaded = fs.readFileSync((await opts.resolveBinary('linux-x64', [])).file, 'utf8');
    return 0;
  },
}));

let file: string;
const connect = () => runRemoteCommand(['me@host:/srv/app'], {}, { writeLine: () => undefined });
beforeEach(() => {
  Object.assign(seen, { uploaded: '', attested: true });
  seen.root = fs.mkdtempSync(path.join(os.tmpdir(), 'remote-cache-'));
  file = releaseCacheFile(seen.root, '9.9.9', ASSET);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  download.mockReset().mockImplementation(async (_url: string, target: string) => {
    fs.writeFileSync(target, BUILD, { flag: 'wx' });
    return sha(BUILD);
  });
});
afterEach(() => fs.rmSync(seen.root, { recursive: true, force: true }));

it('downloads again when the cached build was cut off, then uses the cache', async () => {
  fs.writeFileSync(file, BUILD.slice(0, 9));
  expect(await connect()).toBe(0);
  expect(seen.uploaded).toBe(BUILD);
  expect(await connect()).toBe(0);
  expect(download).toHaveBeenCalledTimes(1);
});

it('never leaves an unfinished download where the cache is looked up', async () => {
  download.mockImplementation(async (_url: string, target: string) => {
    fs.writeFileSync(target, BUILD.slice(0, 9));
    // What another process finds if this one is killed here.
    expect(fs.existsSync(file)).toBe(false);
    throw new Error('connection reset');
  });
  expect(await connect()).toBe(1);
  expect(fs.existsSync(file)).toBe(false);
});

it('keeps a good cached build when the attestation service is down', async () => {
  fs.writeFileSync(file, BUILD);
  seen.attested = false;
  expect(await connect()).toBe(1);
  expect(fs.readFileSync(file, 'utf8')).toBe(BUILD);
  expect(download).not.toHaveBeenCalled();
});

it('sweeps partial downloads of killed processes, not one that may still run', async () => {
  const [dead, live] = [`${file}.111.tmp`, `${file}.222.tmp`];
  for (const partial of [dead, live]) fs.writeFileSync(partial, 'part');
  const old = new Date(Date.now() - 11 * 60_000);
  fs.utimesSync(dead, old, old);
  expect(await connect()).toBe(0);
  expect(fs.readdirSync(path.dirname(file)).sort()).toEqual(
    [path.basename(file), path.basename(live)].sort(),
  );
});
