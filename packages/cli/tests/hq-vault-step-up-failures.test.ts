/** The vault step-up and unseal answer for the password and key file in force. */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { HqVaultStore, hashHqPassword, hqTokenKey, hqVaultMasterKeyPath } from '@wrongstack/hq';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HqVaultRouteState, handleApiVault } from '../src/hq-server/routes/vault-handlers.js';

const TOKEN = 'a'.repeat(64);
/** Runs while the step-up waits for the password check. */
const gate = vi.hoisted(() => ({ verify: undefined as (() => void) | undefined }));
vi.mock('@wrongstack/hq', async (importOriginal) => {
  const real = await importOriginal<typeof import('@wrongstack/hq')>();
  return {
    ...real,
    verifyHqPassword: async (password: string, hash: string) => {
      const ok = await real.verifyHqPassword(password, hash);
      const hook = gate.verify;
      gate.verify = undefined;
      hook?.();
      return ok;
    },
  };
});

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq-vault-step-up-'));
  vi.stubEnv('WRONGSTACK_HQ_VAULT_PASSPHRASE', '');
});
afterEach(async () => {
  gate.verify = undefined;
  vi.unstubAllEnvs();
  await fs.rm(dir, { recursive: true, force: true });
});

async function server(password: string) {
  const key = hqTokenKey({ token: TOKEN });
  const mutableAuth = {
    passwordHash: (await hashHqPassword(password)) as string | undefined,
    browserTokens: new Set([key]),
    browserTokenObjs: new Map([[key, { id: 'admin', token: TOKEN, capabilities: ['auth.admin'] }]]),
  };
  const vault = new HqVaultRouteState(dir);
  const post = async (pathname: string, body: unknown) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
      method: 'POST',
      url: pathname,
      headers: { authorization: `Bearer ${TOKEN}` },
      socket: { remoteAddress: '127.0.0.1' },
    });
    const res = { writeHead: vi.fn(), setHeader: vi.fn(), end: vi.fn() };
    await handleApiVault(req as never, res as never, new URL(pathname, 'http://127.0.0.1'), {
      mutableAuth,
      sessions: new Map(),
      loginAttempts: {
        checkBlocked: () => ({ blocked: false }),
        get: () => undefined,
        recordFailure: () => {},
        delete: () => {},
      },
      dataDir: dir,
      applyAuthFile: () => {},
      trustedProxyHops: 0,
      requireBrowserAuth: undefined,
      vault,
    } as never);
    const answer = JSON.parse(res.end.mock.calls[0]?.[0] as string) as { error?: { code: string } };
    return { status: res.writeHead.mock.calls[0]?.[0] as number, code: answer.error?.code };
  };
  return { mutableAuth, vault, post };
}

it.each([
  ['stays', 'old-password', 200],
  ['is replaced', 'new-password', 403],
  ['is re-hashed', 'old-password', 200],
  ['is removed', undefined, 403],
])('steps up only with the password in force after the check (%s)', async (name, next, status) => {
  const { mutableAuth, vault, post } = await server('old-password');
  const hash = next === undefined ? undefined : await hashHqPassword(next);
  if (name !== 'stays') {
    gate.verify = () => {
      mutableAuth.passwordHash = hash;
    };
  }
  expect((await post('/api/vault/elevate', { password: 'old-password' })).status).toBe(status);
  expect(vault.elevatedUntil('token:admin') !== undefined).toBe(status === 200);
});

it('does not call an unreadable master key file a wrong passphrase', async () => {
  await HqVaultStore.open(dir, 'right phrase');
  const { post } = await server('operator-password');
  expect(await post('/api/vault/unseal', { passphrase: 'wrong' })).toEqual({
    status: 403,
    code: 'VAULT_WRONG_PASSPHRASE',
  });
  await fs.rename(hqVaultMasterKeyPath(dir), path.join(dir, 'moved'));
  expect(await post('/api/vault/unseal', { passphrase: 'right phrase' })).toEqual({
    status: 500,
    code: 'VAULT_ERROR',
  });
  await fs.rename(path.join(dir, 'moved'), hqVaultMasterKeyPath(dir));
  expect((await post('/api/vault/unseal', { passphrase: 'right phrase' })).status).toBe(200);
});
