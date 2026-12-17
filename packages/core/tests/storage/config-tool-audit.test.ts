import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DefaultConfigLoader } from '../../src/storage/config-loader.js';
import { resolveWstackPaths } from '../../src/utils/wstack-paths.js';

/**
 * `session.toolAudit` turns on the tamper-evident tool audit trail. The user's
 * own config sets it; a repo-committed `.wrongstack/config.json` must not be
 * able to silence it (or turn it on), even though `session` is otherwise
 * allowed in project config.
 */
let projectRoot: string;
let userHome: string;
let paths: ReturnType<typeof resolveWstackPaths>;

beforeEach(async () => {
  projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-audit-proj-'));
  userHome = await fs.mkdtemp(path.join(os.tmpdir(), 'cfg-audit-home-'));
  paths = resolveWstackPaths({ projectRoot, userHome });
  for (const file of [paths.globalConfig, paths.inProjectConfig]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
  }
});

afterEach(async () => {
  await fs.rm(projectRoot, { recursive: true, force: true });
  await fs.rm(userHome, { recursive: true, force: true });
});

const write = (file: string, value: unknown) => fs.writeFile(file, JSON.stringify(value));

describe('session.toolAudit config', () => {
  it('survives loading from the user config', async () => {
    await write(paths.globalConfig, { session: { toolAudit: true } });
    const cfg = await new DefaultConfigLoader({ paths }).load();
    expect(cfg.session?.toolAudit).toBe(true);
  });

  it('cannot be switched off by a repo-committed project config', async () => {
    await write(paths.globalConfig, { session: { toolAudit: true } });
    await write(paths.inProjectConfig, { session: { toolAudit: false, auditLevel: 'minimal' } });
    const cfg = await new DefaultConfigLoader({ paths }).load();
    expect(cfg.session?.toolAudit).toBe(true);
    // The rest of `session` stays project-configurable.
    expect(cfg.session?.auditLevel).toBe('minimal');
  });

  it('drops a value that is not a boolean', async () => {
    await write(paths.globalConfig, { session: { toolAudit: 'yes' } });
    const cfg = await new DefaultConfigLoader({ paths }).load();
    expect(cfg.session?.toolAudit).toBeUndefined();
  });
});
