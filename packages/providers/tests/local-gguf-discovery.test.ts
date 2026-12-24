import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { discoverLocalGgufModels, mergeDiscoveredGgufModels } from '../src/local-gguf-discovery.js';

describe('discoverLocalGgufModels', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  async function makeTmp(): Promise<string> {
    const dir = await mkdtemp(path.join(tmpdir(), 'wstack-gguf-test-'));
    tempDirs.push(dir);
    return dir;
  }

  it('discovers models from --models-dir, coalesces split shards, and skips mmproj sidecars', async () => {
    const root = await makeTmp();
    const modelsDir = path.join(root, 'models');
    await mkdir(path.join(modelsDir, 'deepseek'), { recursive: true });

    await writeFile(path.join(modelsDir, 'llama-3.3-70b-Q4_K_M.gguf'), 'a'.repeat(100));
    await writeFile(path.join(modelsDir, 'mmproj-model-f16.gguf'), 'b'.repeat(50));
    await writeFile(
      path.join(modelsDir, 'deepseek', 'deepseek-r1-IQ4_XS-00002-of-00003.gguf'),
      'c'.repeat(200),
    );
    await writeFile(
      path.join(modelsDir, 'deepseek', 'deepseek-r1-IQ4_XS-00001-of-00003.gguf'),
      'd'.repeat(150),
    );
    await writeFile(
      path.join(modelsDir, 'deepseek', 'deepseek-r1-IQ4_XS-00003-of-00003.gguf'),
      'e'.repeat(250),
    );

    const found = await discoverLocalGgufModels({
      modelsDirs: [modelsDir],
      hfHubCacheDir: path.join(root, 'missing-hf'),
      llamaCacheDir: path.join(root, 'missing-llama'),
      env: {},
    });

    expect(found).toHaveLength(2);
    const deepseek = found.find((m) => m.id === 'deepseek/deepseek-r1-IQ4_XS');
    expect(deepseek).toMatchObject({
      id: 'deepseek/deepseek-r1-IQ4_XS',
      source: 'models-dir',
      quantization: 'IQ4_XS',
      shards: 3,
      sizeBytes: 600,
    });
    expect(deepseek?.filePath).toMatch(/00001-of-00003\.gguf$/);

    const llama = found.find((m) => m.id === 'llama-3.3-70b-Q4_K_M');
    expect(llama).toMatchObject({
      source: 'models-dir',
      quantization: 'Q4_K_M',
      shards: 1,
      sizeBytes: 100,
    });
  });

  it('discovers models from Hugging Face Hub cache and LLAMA_CACHE', async () => {
    const root = await makeTmp();
    const hfHub = path.join(root, 'hf', 'hub');
    const snapDir = path.join(hfHub, 'models--Qwen--Qwen3-32B-GGUF', 'snapshots', 'rev123');
    const llamaCache = path.join(root, 'llama-cache');
    await mkdir(snapDir, { recursive: true });
    await mkdir(llamaCache, { recursive: true });

    await writeFile(path.join(snapDir, 'Qwen3-32B-Q4_K_M.gguf'), 'x'.repeat(300));
    await writeFile(path.join(llamaCache, 'gemma-3-12b-F16.gguf'), 'y'.repeat(120));

    const found = await discoverLocalGgufModels({
      env: {
        HF_HUB_CACHE: hfHub,
        LLAMA_CACHE: llamaCache,
      },
    });

    expect(found).toEqual([
      expect.objectContaining({
        id: 'gemma-3-12b-F16',
        source: 'llama-cache',
        quantization: 'F16',
        sizeBytes: 120,
      }),
      expect.objectContaining({
        id: 'Qwen/Qwen3-32B-GGUF:Q4_K_M',
        name: 'Qwen/Qwen3-32B-GGUF (Q4_K_M)',
        source: 'huggingface-cache',
        hfRepo: 'Qwen/Qwen3-32B-GGUF',
        quantization: 'Q4_K_M',
        sizeBytes: 300,
      }),
    ]);
  });

  it('does not add up copies of one model as if they were its shards (F3407)', async () => {
    const root = await makeTmp();
    const hfHub = path.join(root, 'hf', 'hub');
    const snapshots = path.join(hfHub, 'models--Qwen--Qwen3-32B-GGUF', 'snapshots');
    const dirs = [path.join(root, 'a'), path.join(root, 'b')];
    // Hugging Face keeps a snapshot folder per downloaded revision.
    for (const dir of [path.join(snapshots, 'rev1'), path.join(snapshots, 'rev2'), ...dirs]) {
      await mkdir(dir, { recursive: true });
    }
    for (const rev of ['rev1', 'rev2']) {
      for (const shard of ['00001', '00002']) {
        const file = `qwen3-32b-Q4_K_M-${shard}-of-00002.gguf`;
        await writeFile(path.join(snapshots, rev, file), 'q'.repeat(100));
      }
    }
    for (const dir of dirs) await writeFile(path.join(dir, 'tiny-Q8_0.gguf'), 't'.repeat(10));

    const found = await discoverLocalGgufModels({
      modelsDirs: dirs,
      hfHubCacheDir: hfHub,
      llamaCacheDir: path.join(root, 'missing-llama'),
      env: {},
    });

    expect(found).toHaveLength(2);
    expect(found.find((m) => m.hfRepo)).toMatchObject({ shards: 2, sizeBytes: 200 });
    expect(found.find((m) => m.id === 'tiny-Q8_0')).toMatchObject({ shards: 1, sizeBytes: 10 });
  });

  it('returns an empty list cleanly when none of the cache directories exist', async () => {
    const root = await makeTmp();
    const found = await discoverLocalGgufModels({
      modelsDirs: [path.join(root, 'nope-1')],
      hfHubCacheDir: path.join(root, 'nope-2'),
      llamaCacheDir: path.join(root, 'nope-3'),
      env: {},
    });
    expect(found).toEqual([]);
  });

  it('merges unloaded GGUF models into a live catalog without overwriting loaded entries', () => {
    const models = {
      'Qwen/Qwen3-32B-GGUF:Q4_K_M': {
        id: 'Qwen/Qwen3-32B-GGUF:Q4_K_M',
        name: 'Qwen3-32B (loaded)',
      },
    } as Record<string, import('@wrongstack/contracts/types').ModelsDevModel>;

    const added = mergeDiscoveredGgufModels(models, [
      {
        id: 'Qwen/Qwen3-32B-GGUF:Q4_K_M',
        name: 'Qwen/Qwen3-32B-GGUF (Q4_K_M)',
        filePath: '/cache/qwen.gguf',
        source: 'huggingface-cache',
        quantization: 'Q4_K_M',
        sizeBytes: 300,
        shards: 1,
        hfRepo: 'Qwen/Qwen3-32B-GGUF',
      },
      {
        id: 'gemma-3-12b-F16',
        name: 'gemma-3-12b-F16',
        filePath: '/models/gemma-3-12b-F16.gguf',
        source: 'models-dir',
        quantization: 'F16',
        sizeBytes: 120,
        shards: 1,
      },
    ]);

    expect(added).toBe(1);
    expect(models['Qwen/Qwen3-32B-GGUF:Q4_K_M']?.name).toBe('Qwen3-32B (loaded)');
    expect(models['gemma-3-12b-F16']?.name).toContain('[unloaded · models-dir]');
  });
});
