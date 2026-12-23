import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { DefaultConfigLoader } from '@wrongstack/core/storage';
import { resolveWstackPaths } from '@wrongstack/core/utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedContextMeta } from '../src/server/context-meta.js';

/**
 * Exercise fresh and legacy profiles through the loader and the tab together.
 * Either saved alias can opt in; an explicit off wins a conflict.
 */
describe('YOLO turned off in config reaches a WebUI tab', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yolo-off-'));
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function tabYolo(profile: object, cliFlags?: object): Promise<unknown> {
    const paths = resolveWstackPaths({ projectRoot: path.join(dir, 'p'), userHome: dir });
    const file = paths.profileConfig('default');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ version: 1, provider: 'p', model: 'm', ...profile }));
    const config = await new DefaultConfigLoader({ paths }).load({ cliFlags });
    const context = { meta: {} as Record<string, unknown> };
    seedContextMeta(config, context);
    expect(config.yolo, 'the terminal reads the same answer').toBe(context.meta['yolo']);
    return context.meta['yolo'];
  }

  it.each([
    ['nothing set', {}, undefined, false],
    ['legacy top-level opt-in', { yolo: true }, undefined, true],
    ['legacy nested opt-in', { autonomy: { yolo: true } }, undefined, true],
    ['legacy YOLO+', { autonomy: { yoloPlus: true } }, undefined, true],
    ['conflicting aliases', { yolo: true, autonomy: { yolo: false } }, undefined, false],
    ['yolo: false', { yolo: false }, undefined, false],
    ['autonomy.yolo: false', { autonomy: { yolo: false } }, undefined, false],
    ['--no-yolo', {}, { yolo: false }, false],
    ['--no-yolo over a saved on', { yolo: true, autonomy: { yolo: true } }, { yolo: false }, false],
    [
      'yolo: false over a saved YOLO+',
      { yolo: false, autonomy: { yoloPlus: true } },
      undefined,
      false,
    ],
    ['--yolo over a saved off', { yolo: false, autonomy: { yolo: false } }, { yolo: true }, true],
  ])('%s', async (_name, profile, flags, expected) => {
    expect(await tabYolo(profile, flags)).toBe(expected);
  });
});
