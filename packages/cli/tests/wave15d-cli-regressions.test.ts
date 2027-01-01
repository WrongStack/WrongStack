import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { restoreLast } from '../src/config-history.js';
import { resolveClientAddress } from '../src/hq-server/client-address.js';
import { persistConfigSetting } from '../src/settings-menu.js';
import { executeFeatureAndUiSettings } from '../src/slash-commands/settings-feature-ui-mutations.js';
import { executeHqAndAutonomySettings } from '../src/slash-commands/settings-hq-autonomy-mutations.js';
import { executeSettingsReset } from '../src/slash-commands/settings-reset.js';

const tempDirs: string[] = [];
afterEach(async () => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d) await fs.rm(d, { recursive: true, force: true }).catch(() => {});
  }
});

describe('Wave 15D CLI regressions (F1270-F1275)', () => {
  it('F1270: resolveClientAddress preserves positional X-Forwarded-For slots on unparseable entries', () => {
    const ip = resolveClientAddress(
      {
        socket: { remoteAddress: '10.0.0.2' },
        headers: { 'x-forwarded-for': '198.51.100.77, unknown, 10.0.0.1' },
      } as never,
      2,
    );
    expect(ip).toBe('10.0.0.2');
  });

  it('F1271: executeSettingsReset matches camelCase/PascalCase sections case-insensitively', async () => {
    let confirmed = false;
    await executeSettingsReset(
      ['circuitBreaker'],
      {} as never,
      {
        confirm: async () => {
          confirmed = true;
          return false;
        },
      } as never,
      'default',
    );
    expect(confirmed).toBe(true);
  });

  it('F1272: restoreLast rejects non-object JSON without overwriting config.json', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15d-f1272-'));
    tempDirs.push(base);
    const cfg = path.join(base, 'config.json');
    await fs.writeFile(cfg, '{"version":1,"provider":"openai"}', 'utf8');
    await fs.writeFile(`${cfg}.last`, 'null', 'utf8');
    const res = await restoreLast(undefined, cfg);
    expect(res.ok).toBe(false);
    expect(await fs.readFile(cfg, 'utf8')).toContain('openai');
  });

  it('F1273: persistConfigSetting accepts UTF-8 BOM-prefixed config.json', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15d-f1273-'));
    tempDirs.push(base);
    const cfg = path.join(base, 'config.json');
    await fs.writeFile(cfg, '\uFEFF{"version":1}', 'utf8');
    await persistConfigSetting(
      {
        profileConfigPath: cfg,
        forceGlobal: true,
        updateStore: false,
        configStore: { get: () => ({}), set: () => {} },
      } as never,
      (c) => {
        c['yolo'] = true;
      },
    );
    expect(JSON.parse(await fs.readFile(cfg, 'utf8')).yolo).toBe(true);
  });

  it('F1274: /settings delay rejects seconds that overflow milliseconds', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15d-f1274-'));
    tempDirs.push(base);
    const cfg = path.join(base, 'config.json');
    await fs.writeFile(cfg, '{"version":1}', 'utf8');
    const deps = {
      profileConfigPath: cfg,
      forceGlobal: true,
      updateStore: false,
      configStore: { get: () => ({}), set: () => {} },
    } as never;
    await executeHqAndAutonomySettings('delay', ['30'], deps, {} as never, 'default');
    await executeHqAndAutonomySettings('delay', ['1e306'], deps, {} as never, 'default');
    expect(JSON.parse(await fs.readFile(cfg, 'utf8')).autonomy?.autoProceedDelayMs).toBe(30_000);
  });

  it('F1275: /settings thinking-word rejects multi-word values', async () => {
    const base = await fs.mkdtemp(path.join(os.tmpdir(), 'w15d-f1275-'));
    tempDirs.push(base);
    const cfg = path.join(base, 'config.json');
    await fs.writeFile(cfg, '{"version":1}', 'utf8');
    const deps = {
      profileConfigPath: cfg,
      forceGlobal: true,
      updateStore: false,
      configStore: { get: () => ({}), set: () => {} },
    } as never;
    await executeFeatureAndUiSettings('thinking-word', ['vibing'], deps, {} as never, 'default');
    await executeFeatureAndUiSettings(
      'thinking-word',
      ['hello', 'world'],
      deps,
      {} as never,
      'default',
    );
    expect(JSON.parse(await fs.readFile(cfg, 'utf8')).autonomy?.thinkingWord).toBe('vibing');
  });
});
