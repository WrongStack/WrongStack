import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { aggregateAll, runBenchmark, type TaskResult, writeRunManifest } from '@wrongstack/bench';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseArgs } from '../src/arg-parser.js';
import type { SubcommandDeps } from '../src/subcommands/contracts.js';
import { benchCmd } from '../src/subcommands/handlers/bench.js';

// Keep CLI parsing, model resolution and file I/O real. Never launch a model.
vi.mock('@wrongstack/bench', async (original) => ({
  ...(await original<typeof import('@wrongstack/bench')>()),
  runBenchmark: vi.fn(),
}));

const cell = { label: 'baseline', provider: 'fixture', model: 'one' };
const fingerprint = {
  cliVersion: '1.0.0',
  toolNames: ['read'],
  maxIterations: 20,
  yolo: true,
  subsetId: 'smoke:fixture',
  hash: '0123456789ab',
};
const row = (taskId: string, passed = true): TaskResult => ({
  taskId,
  cell,
  run: {
    status: 'completed',
    finalText: 'done',
    iterations: 1,
    tokensIn: 10,
    tokensOut: 5,
    costUsd: 0.01,
    elapsedMs: 100,
    exitCode: 0,
  },
  grade: { passed },
  tools: { totalCalls: 1, editCalls: 1, editErrors: 0, rateLimitRetries: 0 },
});
const retained = JSON.stringify(row('smoke/keep'));
const originalRows = `${retained}\r\n${JSON.stringify(row('smoke/retry', false))}\r\n{"taskId":`;
const runDir = 'saved run';
let cwd: string;
const renderer = { write: vi.fn(), writeInfo: vi.fn(), writeError: vi.fn() };

beforeEach(async () => {
  cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'bench-preflight-'));
  vi.clearAllMocks();
  vi.mocked(runBenchmark).mockReset().mockRejectedValue(new Error('unexpected launch'));
});

afterEach(async () => {
  await fs.rm(cwd, { recursive: true, force: true });
});

function run(...args: string[]) {
  const { flags } = parseArgs(['bench', 'run', ...args]);
  return benchCmd(['run'], { cwd, renderer, flags } as unknown as SubcommandDeps);
}

async function savedRun(model = cell.model) {
  const dir = path.join(cwd, runDir);
  await writeRunManifest(dir, {
    suite: 'smoke',
    startedAt: '2026-01-01T00:00:00Z',
    fingerprint,
    cells: [cell],
    planned: 2,
    flags: { suite: 'smoke', cell: `baseline=fixture/${model}` },
  });
  const file = path.join(dir, 'results.jsonl');
  await fs.writeFile(file, originalRows);
  return () => fs.readFile(file, 'utf8');
}

describe('bench run preflight', () => {
  it.each([
    [['--resume'], '--resume <run-dir>'],
    [['--resume='], '--resume <run-dir>'],
    [['--resume', '  '], '--resume <run-dir>'],
    [['--resume', runDir, '--rerun'], '--rerun <prefixes>'],
    [['--resume', runDir, '--concurrency'], '--concurrency <N>'],
    [['--limit'], '--limit <N>'],
    [['--cell='], '--cell <spec>'],
  ] as const)(
    'rejects incomplete flags %j before falling back to defaults',
    async (args, usage) => {
      expect(await run(...args)).toBe(1);
      expect(renderer.writeError).toHaveBeenCalledWith(expect.stringContaining(usage));
      expect(runBenchmark).not.toHaveBeenCalled();
      expect(await fs.readdir(cwd)).toEqual([]);
    },
  );

  it.each([
    ['different harness', 'abcdef123456', 2, 'harness changed'],
    ['changed repeat count', fingerprint.hash, 4, 'planned'],
  ] as const)('leaves every byte intact on refusal: %s', async (_, hash, planned, reason) => {
    const readRows = await savedRun();
    vi.mocked(runBenchmark).mockImplementationOnce(async ({ onStart }) => {
      await onStart?.({
        fingerprint: { ...fingerprint, hash },
        subsetId: fingerprint.subsetId,
        planned,
      });
      throw new Error('unexpected acceptance');
    });
    expect(await run('--resume', runDir, '--rerun', 'smoke/retry')).toBe(1);
    expect(await readRows()).toBe(originalRows);
    expect(renderer.writeError).toHaveBeenCalledWith(expect.stringContaining(reason));
  });

  it('preserves selected rows when interrupted during startup', async () => {
    const readRows = await savedRun();
    const existing = new Set(process.listeners('SIGINT'));
    vi.mocked(runBenchmark).mockImplementationOnce(async ({ onStart }) => {
      // Invoke only the handler installed by this command, never the test runner's.
      const stop = process.listeners('SIGINT').find((handler) => !existing.has(handler));
      stop?.('SIGINT');
      await onStart?.({ fingerprint, subsetId: fingerprint.subsetId, planned: 2 });
      throw new Error('unexpected acceptance');
    });
    expect(await run('--resume', runDir, '--rerun', 'smoke/retry')).toBe(130);
    expect(await readRows()).toBe(originalRows);
    expect(process.listeners('SIGINT')).toEqual([...existing]);
  });

  it.each([[], ['--rerun', 'smoke/retry']])(
    'refuses a changed model under the same label with extra flags %j',
    async (...extra) => {
      const readRows = await savedRun('two');
      expect(await run('--resume', runDir, ...extra)).toBe(1);
      expect(await readRows()).toBe(originalRows);
      expect(renderer.writeError).toHaveBeenCalledWith(expect.stringContaining('model matrix'));
      expect(runBenchmark).not.toHaveBeenCalled();
    },
  );

  it('preserves the unselected row through streaming and final report publication', async () => {
    const readRows = await savedRun();
    const retry = row('smoke/retry');
    const expected = `${retained}\n${JSON.stringify(retry)}\n`;
    let streamed: string | undefined;
    vi.mocked(runBenchmark).mockImplementationOnce(async (opts) => {
      await opts.onStart?.({ fingerprint, subsetId: fingerprint.subsetId, planned: 2 });
      await opts.onResult?.(retry);
      streamed = await readRows();
      const results = [...(opts.priorResults ?? []), retry];
      return {
        suite: opts.suite.id,
        finishedAt: '2026-01-01T00:01:00Z',
        fingerprint,
        cells: aggregateAll(opts.config.cells, results),
        results,
      };
    });
    expect(await run('--resume', runDir, '--rerun', 'smoke/retry')).toBe(0);
    expect(streamed).toBe(expected);
    expect(await readRows()).toBe(expected);
  });

  it('keeps the original until acceptance, then removes only selected rows and a torn tail', async () => {
    const readRows = await savedRun();
    let beforeStart: string | undefined;
    vi.mocked(runBenchmark).mockImplementationOnce(async ({ onStart }) => {
      beforeStart = await readRows();
      await onStart?.({ fingerprint, subsetId: fingerprint.subsetId, planned: 2 });
      throw new Error('interrupted after acceptance');
    });
    expect(await run('--resume', runDir, '--rerun', 'smoke/retry', '--concurrency', '2')).toBe(1);
    expect(beforeStart).toBe(originalRows);
    expect(await readRows()).toBe(`${retained}\n`);
    expect(runBenchmark).toHaveBeenCalledWith(
      expect.objectContaining({
        config: expect.objectContaining({ concurrency: 2 }),
        priorResults: [JSON.parse(retained)],
      }),
    );
    expect(renderer.writeError).toHaveBeenCalledWith('interrupted after acceptance');
  });
});
