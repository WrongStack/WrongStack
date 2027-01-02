/** A login that overlaps a password change must end on the current password. */
import { scryptSync } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import {
  HQ_AUTH_FILE_VERSION,
  hashHqPassword,
  mutateHqAuthFile,
  readHqAuthFile,
  verifyHqPassword,
  writeHqAuthFile,
} from '@wrongstack/hq';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createHqAuthState } from '../src/hq-server/auth-state.js';
import { LoginAttemptStore } from '../src/hq-server/login-attempt-store.js';
import { handleApiLogin } from '../src/hq-server/routes/auth/password-routes.js';
import type { HqSessionEntry } from '../src/hq-server/types.js';

/** Runs while the login waits, right before the named step does its work. */
const gate = vi.hoisted(() => ({
  verify: undefined as (() => Promise<void>) | undefined,
  hash: undefined as (() => Promise<void>) | undefined,
}));
vi.mock('@wrongstack/hq', async (importOriginal) => {
  const real = await importOriginal<typeof import('@wrongstack/hq')>();
  const run = async (step: 'verify' | 'hash') => {
    const hook = gate[step];
    gate[step] = undefined;
    await hook?.();
  };
  return {
    ...real,
    verifyHqPassword: async (password: string, hash: string) => {
      await run('verify');
      return real.verifyHqPassword(password, hash);
    },
    hashHqPassword: async (password: string) => {
      await run('hash');
      return real.hashHqPassword(password);
    },
  };
});

let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hq-login-race-'));
});
afterEach(async () => {
  gate.verify = undefined;
  gate.hash = undefined;
  await fs.rm(dir, { recursive: true, force: true });
});

function legacyHash(password: string): string {
  const salt = Buffer.alloc(16, 7);
  const key = scryptSync(password, salt, 32, { N: 1 << 14, r: 8, p: 1, maxmem: 64 << 20 });
  return `scrypt$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

async function start(passwordHash: string) {
  await writeHqAuthFile(dir, {
    version: HQ_AUTH_FILE_VERSION,
    updatedAt: new Date().toISOString(),
    browserTokens: [],
    clientTokens: [],
    passwordHash,
    cookieSecret: 'before',
  });
  const state = createHqAuthState(await readHqAuthFile(dir), dir);
  const sessions = new Map<string, HqSessionEntry>();
  const attempts = new LoginAttemptStore(dir, { debounceMs: 60_000 });
  const login = async (password: string): Promise<number> => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ password }))]), {
      headers: {},
      socket: { remoteAddress: '127.0.0.1' },
    });
    const writeHead = vi.fn();
    const res = { writeHead, setHeader: vi.fn(), end: vi.fn() };
    const auth = state.mutableAuth;
    await handleApiLogin(req as never, res as never, auth, sessions, attempts, false, 0, dir);
    return writeHead.mock.calls[0]?.[0] as number;
  };
  /** What `POST /api/auth/password` does once the new hash exists. */
  const change = (hash: string) => async (): Promise<void> => {
    state.apply(
      await mutateHqAuthFile(dir, (current) => ({
        ...current,
        passwordHash: hash,
        cookieSecret: 'after',
      })),
    );
    sessions.clear();
  };
  const accepts = async (password: string) =>
    verifyHqPassword(password, (await readHqAuthFile(dir)).passwordHash ?? '');
  return { sessions, attempts, login, change, accepts };
}

it('refuses the old password when the change lands during the check', async () => {
  const hq = await start(await hashHqPassword('old-password'));
  gate.verify = hq.change(await hashHqPassword('new-password'));
  expect(await hq.login('old-password')).toBe(401);
  expect(hq.sessions.size).toBe(0);
  // The counter, not `blocked`: the first block lasts 2 s and can be over on a busy machine.
  expect(hq.attempts.get('127.0.0.1')?.count).toBe(1);
});

it('does not write the old password back over a change made during the hash upgrade', async () => {
  const hq = await start(legacyHash('old-password'));
  gate.hash = hq.change(await hashHqPassword('new-password'));
  expect(await hq.login('old-password')).toBe(401);
  expect(hq.sessions.size).toBe(0);
  expect(await hq.accepts('new-password')).toBe(true);
  expect(await hq.accepts('old-password')).toBe(false);
});

it('accepts a correct password while its hash is upgraded by another login', async () => {
  const hq = await start(legacyHash('same-password'));
  gate.verify = hq.change(await hashHqPassword('same-password'));
  expect(await hq.login('same-password')).toBe(200);
  expect(hq.sessions.size).toBe(1);
  expect(hq.attempts.checkBlocked('127.0.0.1').blocked).toBe(false);
});

it('still upgrades an old hash on an undisturbed login', async () => {
  const old = legacyHash('same-password');
  const hq = await start(old);
  expect(await hq.login('same-password')).toBe(200);
  expect((await readHqAuthFile(dir)).passwordHash).not.toBe(old);
  expect(await hq.accepts('same-password')).toBe(true);
});
