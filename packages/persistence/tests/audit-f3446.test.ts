import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  __resetIpcEndpointSecretForTests,
  _ipcEndpointSecretOps,
  ipcEndpointSecret,
  privateEndpointKey,
} from '../src/ipc-endpoint-secret.js';

describe('Round 7 persistence audit regression (F3446)', () => {
  it('atomically repairs corrupt or empty ipc-endpoint.secret files without overwriting valid secrets', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3446-test-'));
    const origFile = _ipcEndpointSecretOps.file;
    try {
      const f1 = join(dir, 'corrupt.secret');
      writeFileSync(f1, 'not-a-secret\n', 'utf8');
      _ipcEndpointSecretOps.file = () => f1;
      __resetIpcEndpointSecretForTests();
      const s1 = ipcEndpointSecret();
      expect(s1).toMatch(/^[0-9a-f]{64}$/);
      expect(readFileSync(f1, 'utf8').trim()).toBe(s1);
      const pub = '0123456789abcdef01234567';
      expect(privateEndpointKey(pub)).not.toBe(pub);

      const f2 = join(dir, 'empty.secret');
      writeFileSync(f2, '', 'utf8');
      _ipcEndpointSecretOps.file = () => f2;
      __resetIpcEndpointSecretForTests();
      const s2 = ipcEndpointSecret();
      expect(s2).toMatch(/^[0-9a-f]{64}$/);

      const valid = 'ab'.repeat(32);
      const f3 = join(dir, 'valid.secret');
      writeFileSync(f3, `${valid}\n`, 'utf8');
      _ipcEndpointSecretOps.file = () => f3;
      __resetIpcEndpointSecretForTests();
      expect(ipcEndpointSecret()).toBe(valid);
    } finally {
      _ipcEndpointSecretOps.file = origFile;
      __resetIpcEndpointSecretForTests();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
