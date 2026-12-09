import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { __createIpcEndpointSecretForTests } from '../src/ipc-endpoint-secret.js';

const { execFileSync } = vi.hoisted(() => ({ execFileSync: vi.fn() }));
vi.mock('node:child_process', () => ({ execFileSync }));

afterEach(() => {
  vi.unstubAllEnvs();
  execFileSync.mockClear();
});

it.skipIf(process.platform !== 'win32')(
  'gives both Windows ACL calls only the OS environment they need',
  () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wst-ipc-env-'));
    const file = path.join(dir, 'nested', 'ipc-endpoint.secret');
    const systemRoot = 'C:\\Windows';
    vi.stubEnv('SystemRoot', systemRoot);
    vi.stubEnv('OPENAI_API_KEY', 'ipc-test-synthetic-key');
    try {
      expect(__createIpcEndpointSecretForTests(file)).toMatch(/^[a-f0-9]{64}$/);
      expect(execFileSync).toHaveBeenCalledTimes(2);
      expect(execFileSync.mock.calls.map(([, , options]) => options.env ?? 'inherited')).toEqual([
        { SystemRoot: systemRoot },
        { SystemRoot: systemRoot },
      ]);
      expect(execFileSync.mock.calls.map(([program]) => program)).toEqual([
        path.join(systemRoot, 'System32', 'icacls.exe'),
        path.join(systemRoot, 'System32', 'icacls.exe'),
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
);
