import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Config } from '@wrongstack/contracts/types';
import { noOpVault } from '@wrongstack/core/security';
import { afterEach, describe, expect, it } from 'vitest';
import { seedContextMeta } from '../src/server/context-meta.js';
import { persistPrefsToConfig } from '../src/server/pref-helpers.js';

const seed = (config: object): Record<string, unknown> => {
  const context = { meta: {} as Record<string, unknown> };
  seedContextMeta(config as Config, context);
  return context.meta;
};

describe('saved prefs reach the code that uses them', () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await fs.rm(dir, { recursive: true, force: true });
  });

  it('turns advanced reads on at boot, not only when the switch is flipped', () => {
    expect(seed({ autonomy: { readAdvancedMode: true } })['tools.read.advancedMode']).toBe(true);
    expect(seed({ autonomy: {} })['tools.read.advancedMode']).toBe(false);
  });

  it('reads the multi-diff threshold where the terminal keeps it, then the old WebUI place', () => {
    const tools = { multiDiffSummaryThreshold: 20 };
    const autonomy = { multiDiffSummaryThreshold: 9 };
    expect(seed({ tools, autonomy })['multiDiffSummaryThreshold']).toBe(20);
    expect(seed({ autonomy })['multiDiffSummaryThreshold']).toBe(9);
    expect(seed({})['multiDiffSummaryThreshold']).toBe(5);
  });

  it('saves the multi-diff threshold under tools and drops the old copy', async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ws-prefs-readers-'));
    const profileConfigPath = path.join(dir, 'config.json');
    await fs.writeFile(
      profileConfigPath,
      JSON.stringify({ tools: { maxIterations: 3 }, autonomy: { multiDiffSummaryThreshold: 9 } }),
    );
    await persistPrefsToConfig(
      { profileConfigPath, vault: noOpVault, logger: { warn: () => {} } },
      { lock: Promise.resolve() },
      { multiDiffSummaryThreshold: 12 },
    );
    const saved = JSON.parse(await fs.readFile(profileConfigPath, 'utf8'));
    expect(saved.tools).toEqual({ maxIterations: 3, multiDiffSummaryThreshold: 12 });
    expect(saved.autonomy).toEqual({});
  });
});
