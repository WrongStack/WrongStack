import type { Config } from '@wrongstack/contracts/types/config';
import {
  MAX_COUNCIL_CONCURRENCY,
  MAX_COUNCIL_DELIBERATION_ROUNDS,
} from '@wrongstack/core/execution';
import { validateAgainstSchema } from '@wrongstack/core/utils';
import { describe, expect, it, vi } from 'vitest';
import type { FallbackManageToolOptions } from '../../src/management/fallback-manage-tool-options.js';
import { createManagementTools } from '../../src/management/settings-tools.js';

function setup(extra: Partial<Config> = {}) {
  const stored: Record<string, unknown> = {
    brain: { council: { quorum: 0.6 } },
    extensions: {
      'wstack-chimera': { maxFiles: 12, privateData: 'hidden' },
      other: { untouched: true },
    },
    fallbackProfiles: { strong: ['p/a', 'p/b'] },
  };
  let live = {
    ...structuredClone(stored),
    provider: 'p',
    model: 'a',
    favoriteModels: ['p/a', 'p/b'],
    context: {
      warnThreshold: 0.6,
      softThreshold: 0.7,
      hardThreshold: 0.9,
      preserveK: 3,
      eliseThreshold: 100,
    },
    ...extra,
  } as Config;
  const updateConfig = vi.fn<FallbackManageToolOptions['updateConfig']>(async (mutate, project) => {
    mutate(stored);
    if (project) live = { ...live, ...project(live) };
  });
  const tools = createManagementTools({
    profileConfigPath: 'fixture/profile',
    getConfig: () => live,
    updateConfig,
  });
  const tool = (name: string) => {
    const found = tools.find((t) => t.name === name);
    if (!found) throw new Error(`Not registered: ${name}`);
    return found;
  };
  const run = (name: string, input: unknown) =>
    tool(name).execute(input, {} as never, { signal: AbortSignal.timeout(5000) });
  async function prepare(changes: unknown) {
    const result = await run('config_preview', { changes });
    if (!result || typeof result !== 'object' || !('revision' in result))
      throw new Error('Missing revision');
    return { changes, revision: result.revision };
  }
  return { stored, live: () => live, updateConfig, tool, run, prepare };
}

describe('schema-backed profile management', () => {
  it('only exposes allowlisted settings and requires confirmation for writes', async () => {
    const h = setup();
    for (const name of ['config_describe', 'config_get', 'config_preview']) {
      expect(h.tool(name)).toMatchObject({
        mutating: false,
        permission: 'auto',
        category: 'config',
      });
    }
    expect(h.tool('config_apply')).toMatchObject({
      permission: 'confirm',
      riskTier: 'destructive',
      mutating: true,
      capabilities: ['config.mutate'],
    });
    expect(h.tool('config_apply').writeTargets?.({})).toEqual(['fixture/profile']);
    expect(await h.run('config_describe', { query: 'quorum' })).toMatchObject({
      domains: { brain: { fields: expect.arrayContaining(['council']) } },
    });
    expect(await h.run('config_describe', { domain: 'chimera' })).toMatchObject({
      domains: {
        chimera: {
          schema: {
            additionalProperties: false,
            properties: { cascadeOn: { enum: ['off', 'critical', 'high'] } },
          },
        },
      },
    });
    expect(await h.run('config_get', { domain: 'chimera' })).toEqual({
      domain: 'chimera',
      settings: { maxFiles: 12 },
    });
    await expect(h.run('config_get', { domain: 'extensions' })).rejects.toThrow();
    await expect(h.run('config_get', { domain: 'brain', path: 'providers' })).rejects.toThrow();
    expect(h.updateConfig).not.toHaveBeenCalled();
  });

  it('does not expose unrecognized voter fields in reads or previews', async () => {
    const seat = { model: 'a', internal: 'hidden' };
    const h = setup({ brain: { council: { voters: [seat] } } });
    expect(await h.run('config_get', { domain: 'brain' })).toMatchObject({
      settings: { council: { voters: '[invalid]' } },
    });
    await expect(h.prepare({ brain: { council: { voters: ['p/a'] } } })).rejects.toThrow(
      /malformed/,
    );
  });

  const invalidInputs: Record<string, unknown>[] = [
    { brain: { council: { maxConcurrency: MAX_COUNCIL_CONCURRENCY + 1 } } },
    { brain: { council: { deliberationRounds: MAX_COUNCIL_DELIBERATION_ROUNDS + 1 } } },
    { brain: { council: { voters: [{ model: 'a', ignored: true }] } } },
    { brain: { council: { unknown: 1 } } },
    { brain: { mode: 'ask' } },
    { brain: { models: [{}] } },
    { chimera: { maxFiles: 1.5 } },
    { chimera: { cascadeOn: 'medium' } },
    { chimera: { maxTokens: 128 } },
    { chimera: { maxCascadeDepth: -1 } },
    { chimera: { enabled: 'yes' } },
    { autoReview: { autoFix: 'auto' } },
    { fleet: { budget: { maxCostUsd: Infinity } } },
    { routing: { fallbackGateSeconds: 61 } },
    { runtime: { maxConcurrent: 0 } },
    { preferences: { icons: 'never' } },
    { sage: { inject: { minImportance: 1.2 } } },
    { extensions: { arbitrary: {} } },
    { brain: { constructor: 'invalid' } },
  ];
  it.each(invalidInputs)('schema and direct execution reject %j', async (changes) => {
    const h = setup();
    for (const name of ['config_preview', 'config_apply']) {
      const input = { changes, ...(name === 'config_apply' ? { revision: '0'.repeat(64) } : {}) };
      expect(validateAgainstSchema(input, h.tool(name).inputSchema).ok).toBe(false);
      await expect(h.run(name, input)).rejects.toThrow();
    }
    expect(h.updateConfig).not.toHaveBeenCalled();
  });

  it.each([
    [{}, /at least one/],
    [{ brain: { council: {} } }, /at least one/],
    [{ brain: { council: { quorum: 0 } } }, /quorum/],
    [{ brain: { council: { voters: [{ model: 'a', weight: 0 }] } } }, /weight/],
    [{ brain: { models: ['p/no'] } }, /favorite/],
    [{ chimera: { fallbackModels: ['p/no'] } }, /favorite/],
    [{ autoReview: { fallbackProfile: 'missing' } }, /profile/],
    [{ refiner: { refinerFallbackProfile: 'constructor' } }, /profile/],
    [{ context: { warnThreshold: 0.8 } }, /warn < soft < hard/],
  ] as const)('rejects invalid semantics for %j before writing', async (changes, reason) => {
    const h = setup();
    await expect(h.prepare(changes)).rejects.toThrow(reason);
    expect(h.updateConfig).not.toHaveBeenCalled();
  });

  it('rejects disabled model references', async () => {
    const h = setup({ disabledModels: ['p/b'] });
    await expect(h.prepare({ chimera: { fallbackProfile: 'strong' } })).rejects.toThrow(/disabled/);
  });

  it('maps all domains in one update without persisting inherited values', async () => {
    const h = setup();
    const changes = {
      brain: {
        mode: 'interactive',
        strategy: 'round-robin',
        models: ['p/a', 'p/b'],
        council: {
          maxConcurrency: MAX_COUNCIL_CONCURRENCY,
          judge: 'p/a',
          voters: [{ provider: 'p', model: 'b', weight: 2 }],
        },
      },
      chimera: {
        maxFiles: 30,
        fallbackModels: ['p/a'],
        fallbackProfile: 'strong',
        cascadeOn: 'critical',
      },
      autoReview: { debounceMs: 0, modelSelection: 'random' },
      refiner: { refinerFallbackProfile: 'strong' },
      fleet: { budget: { maxTokens: 1000 }, lifecycle: { retireOnTaskComplete: false } },
      runtime: { maxConcurrent: 3 },
      preferences: { icons: 'ascii' },
      routing: { fallbackGateSeconds: 0 },
      sage: { inject: { minScore: 0.4 } },
      context: { softThreshold: 0.8 },
    };
    const before = structuredClone(h.stored);
    const preview = await h.prepare(changes);
    expect(h.stored).toEqual(before);
    expect(h.updateConfig).not.toHaveBeenCalled();
    await h.run('config_apply', preview);
    expect(h.updateConfig).toHaveBeenCalledTimes(1);
    expect(h.stored).toEqual({
      ...before,
      brain: { ...changes.brain, council: { quorum: 0.6, ...changes.brain.council } },
      extensions: {
        'wstack-chimera': { ...changes.chimera, privateData: 'hidden' },
        'wstack-auto-review': changes.autoReview,
        other: { untouched: true },
      },
      autonomy: changes.refiner,
      fleet: changes.fleet,
      maxConcurrent: 3,
      icons: 'ascii',
      fallbackGateSeconds: 0,
      Sage: changes.sage,
      context: { softThreshold: 0.8 },
    });
    expect(h.live().context).toMatchObject({
      warnThreshold: 0.6,
      softThreshold: 0.8,
      hardThreshold: 0.9,
    });
    const reset = await h.prepare({ chimera: { fallbackProfile: null } });
    await h.run('config_apply', reset);
    expect(h.stored.extensions).toMatchObject({ 'wstack-chimera': { maxFiles: 30 } });
    expect(h.live().extensions?.['wstack-chimera']).not.toHaveProperty('fallbackProfile');
  });

  it('honors cancellation while queued for persistence', async () => {
    const h = setup();
    const controller = new AbortController();
    const preview = await h.prepare({ chimera: { maxFiles: 25 } });
    const before = structuredClone(h.stored);
    h.updateConfig.mockImplementationOnce(async (mutate) => {
      controller.abort(new Error('Cancelled'));
      mutate(h.stored);
    });
    await expect(
      h.tool('config_apply').execute(preview, {} as never, { signal: controller.signal }),
    ).rejects.toThrow('Cancelled');
    expect(h.stored).toEqual(before);
  });

  it('binds preview to the exact changes and current state', async () => {
    const h = setup();
    const preview = await h.prepare({ chimera: { maxFiles: 20 } });
    await expect(
      h.run('config_apply', { ...preview, changes: { chimera: { maxFiles: 25 } } }),
    ).rejects.toThrow(/stale/);
    h.live().activeProfile = 'changed';
    await expect(h.run('config_apply', preview)).rejects.toThrow(/stale/);
    expect(h.updateConfig).not.toHaveBeenCalled();
  });

  it('aborts the entire batch if a persisted leaf changed while waiting for the host', async () => {
    const h = setup();
    const preview = await h.prepare({ brain: { mode: 'interactive' }, chimera: { maxFiles: 20 } });
    h.stored.extensions = { 'wstack-chimera': { maxFiles: 16 } };
    const before = structuredClone(h.stored);
    await expect(h.run('config_apply', preview)).rejects.toThrow(/differs/);
    expect(h.stored).toEqual(before);
    expect(h.live().brain).not.toHaveProperty('mode');
  });
});
