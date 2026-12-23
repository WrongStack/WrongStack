import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { SyncConfig } from '@wrongstack/contracts/types/config';
import { resolveWstackPaths, type WstackPaths } from '../../src/utils/wstack-paths.js';

export const mockSyncConfig: SyncConfig = {
  enabled: true,
  githubToken: '',
  repo: 'testuser/testrepo',
  categories: ['settings', 'prompts'],
};

export async function withTempDir(
  fn: (dir: string, paths: WstackPaths) => Promise<void>,
): Promise<void> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cloudsync-test-'));
  try {
    const paths = resolveWstackPaths({ projectRoot: dir, userHome: dir });
    await fn(dir, { ...paths, configDir: dir });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}
