import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ConfigStore } from '@wrongstack/contracts/types';
import { DefaultConfigLoader } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { seedContextMeta } from '@wrongstack/webui-server';
import { expect, it } from 'vitest';
import { readTuiSettings } from '../src/boot/tui-settings-read.js';
import { seedConfigToMeta } from '../src/webui-server/prefs-seeding.js';

it.each([
  ['fresh', {}, undefined, false, 'off'],
  ['legacy', { autonomy: { yolo: true, defaultMode: 'auto' } }, undefined, true, 'auto'],
  ['explicit off', { yolo: true, autonomy: { defaultMode: 'suggest' } }, false, false, 'suggest'],
  [
    'conflicting aliases',
    { yolo: false, autonomy: { yolo: true, yoloPlus: true } },
    undefined,
    false,
    'off',
  ],
  ['explicit on', { yolo: false }, true, true, 'off'],
] as const)(
  'keeps %s settings consistent across launch surfaces',
  async (_name, profile, flag, yolo, mode) => {
    const home = await mkdtemp(join(tmpdir(), 'wstack-settings-'));
    try {
      const paths = resolveWstackPaths({ projectRoot: join(home, 'project'), userHome: home });
      const profileConfigPath = paths.profileConfig('default');
      await mkdir(dirname(profileConfigPath), { recursive: true });
      await writeFile(
        profileConfigPath,
        JSON.stringify({ provider: 'mock', model: 'test', ...profile }),
      );
      const cfg = await new DefaultConfigLoader({ paths }).load({
        cliFlags: flag === undefined ? {} : { yolo: flag },
      });
      expect(cfg.yolo).toBe(yolo);
      const store: Pick<ConfigStore, 'get'> = { get: () => cfg };
      expect(readTuiSettings(store as ConfigStore)).toMatchObject({ yolo, mode });
      const standalone = { meta: {} };
      seedContextMeta(cfg, standalone);
      const embedded = { meta: {} };
      await seedConfigToMeta({ agent: { ctx: embedded }, appConfig: cfg, profileConfigPath });
      for (const ctx of [standalone, embedded])
        expect(ctx.meta).toMatchObject({ yolo, autonomy: mode, yoloPlus: false });
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  },
);
