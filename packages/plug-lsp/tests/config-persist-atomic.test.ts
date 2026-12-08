import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { persistServerConfig, serverConfigPath } from '../src/config-persist.js';

const origHome = process.env['WRONGSTACK_HOME'];
const cleanupDirs: string[] = [];

afterEach(async () => {
  if (origHome === undefined) delete process.env['WRONGSTACK_HOME'];
  else process.env['WRONGSTACK_HOME'] = origHome;
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop();
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

describe('persistServerConfig atomic persistence', () => {
  it('replaces a read-only config.local.json without leaking temp files or dropping credentials', async () => {
    const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-persist-home-'));
    const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lsp-persist-proj-'));
    cleanupDirs.push(tmpHome, projectDir);
    process.env['WRONGSTACK_HOME'] = tmpHome;

    const target = serverConfigPath(projectDir);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(
      target,
      JSON.stringify({ version: 1, providers: { openai: { apiKey: 'sk-secret' } } }),
      'utf8',
    );
    await fs.chmod(target, 0o444);

    try {
      await persistServerConfig(projectDir, 'typescript', { enabled: true });
      const entries = await fs.readdir(path.dirname(target));
      expect(entries.filter((name) => name.endsWith('.tmp'))).toEqual([]);
      const parsed = JSON.parse(await fs.readFile(target, 'utf8')) as {
        providers?: { openai?: { apiKey?: string } };
      };
      expect(parsed.providers?.openai?.apiKey).toBe('sk-secret');
    } finally {
      await fs.chmod(target, 0o666).catch(() => undefined);
    }
  });
});
