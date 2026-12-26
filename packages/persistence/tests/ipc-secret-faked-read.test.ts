import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import {
  __resetIpcEndpointSecretForTests,
  _ipcEndpointSecretOps,
  ipcEndpointSecret,
} from '../src/ipc-endpoint-secret.js';

vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs')>();
  const readFileSync = () => '{"authToken":"owner-token"}';
  return { ...actual, readFileSync, default: { ...actual, readFileSync } };
});

const realFile = _ipcEndpointSecretOps.file;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ipc-secret-faked-'));
afterEach(() => {
  _ipcEndpointSecretOps.file = realFile;
  __resetIpcEndpointSecretForTests();
  fs.rmSync(dir, { recursive: true, force: true });
});

it('does not replace a good secret because one read returned something else', () => {
  const file = path.join(dir, 'ipc-endpoint.secret');
  const secret = 'ab'.repeat(32);
  fs.writeFileSync(file, `${secret}\n`);
  const before = fs.statSync(file).mtimeMs;
  _ipcEndpointSecretOps.file = () => file;
  __resetIpcEndpointSecretForTests();
  expect(ipcEndpointSecret()).toBe(secret);
  expect(fs.statSync(file).mtimeMs).toBe(before);
  expect(fs.readdirSync(dir)).toEqual(['ipc-endpoint.secret']);
});
