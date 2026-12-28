import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { runBenchmark } from '../src/orchestrate.js';
import type { BenchTask, GradeResult } from '../src/types.js';

vi.mock('../src/sandbox-reaper.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/sandbox-reaper.js')>()),
  reapProcessesUnder: async () => 0,
}));

const COMPLETED =
  'process.stdout.write(JSON.stringify({status:"completed",finalText:"ok",usage:{input:1,output:1,iterations:1,cost:0}})+"\\n");';
const BOOT_CRASH =
  'process.stderr.write("Error [ERR_MODULE_NOT_FOUND]: Cannot find module dist/x.js\\n");process.exit(1);';
let dir: string;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'orch-regrade-'));
  await fs.mkdir(path.join(dir, 'template'));
});
afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const task = (id: string, extra: Partial<BenchTask> = {}): BenchTask => ({
  id,
  suite: 'polyglot',
  prompt: 'p',
  templateDir: path.join(dir, 'template'),
  meta: {},
  ...extra,
});
async function bench(script: string, tasks: BenchTask[], grade: () => Promise<GradeResult>) {
  const wstackEntry = path.join(dir, 'fake.cjs');
  await fs.writeFile(wstackEntry, script);
  return runBenchmark({
    suite: { id: 'polyglot', loadTasks: async () => tasks, subsetId: () => 's' },
    config: {
      maxIterations: 2,
      concurrency: 1,
      timeoutMs: 20_000,
      cells: [{ label: 'm', provider: 'p', model: 'm' }],
    },
    grade,
    cliVersion: '0',
    toolNames: [],
    nodeBin: process.execPath,
    wstackEntry,
    bootRetryDelayMs: 0,
  });
}

it('does not grade an exported row again: it has no verdict', async () => {
  const exported = vi.fn(async () => ({ passed: false, graded: false, detail: 'exported' }));
  const report = await bench(COMPLETED, [task('a')], exported);
  expect(exported).toHaveBeenCalledTimes(1);
  expect(report.results[0]?.lastChance).toBeUndefined();

  const failed = vi.fn(async () => ({ passed: false, graded: true, detail: 'red' }));
  expect((await bench(COMPLETED, [task('a')], failed)).results[0]?.lastChance).toBeDefined();
  expect(failed).toHaveBeenCalledTimes(2);
});

it('a retry whose workdir cannot be prepared costs one row, not the benchmark', async () => {
  let copies = 0;
  const prepareWorkdir = async () => {
    if (++copies === 2) throw new Error('EBUSY: locked');
  };
  const grade = vi.fn(async () => ({ passed: true, detail: '' }));
  const report = await bench(BOOT_CRASH, [task('a', { prepareWorkdir }), task('b')], grade);
  expect(report.results.map((row) => row.taskId)).toEqual(['a', 'b']);
  expect(report.results[0]).toMatchObject({
    run: { status: 'crashed' },
    grade: { passed: false, graded: false, detail: expect.stringContaining('EBUSY: locked') },
  });
  expect(grade).toHaveBeenCalledTimes(1);
});
