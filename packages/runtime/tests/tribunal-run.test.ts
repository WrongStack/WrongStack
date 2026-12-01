import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { JsonlFindingStore, JsonlReportStore } from '@wrongstack/builtin-plugins';
import type { Config, SubagentConfig, TaskResult, TaskSpec } from '@wrongstack/contracts/types';
import { isTribunalSnapshotRoot } from '@wrongstack/fleet';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runTribunalReview } from '../src/tribunal/index.js';

let repo: string;
let projectDir: string;
let changeSha: string;

const git = (...args: string[]): string =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();

async function write(rel: string, text: string): Promise<void> {
  await fs.mkdir(path.dirname(path.join(repo, rel)), { recursive: true });
  await fs.writeFile(path.join(repo, rel), text);
}

const SCENARIO = 'divide(1, 0) now returns Infinity where callers expect the "zero" error';

beforeEach(async () => {
  repo = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-run-'));
  projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tribunal-proj-'));
  git('init', '-q');
  git('config', 'core.autocrlf', 'false');
  git('config', 'user.email', 'tribunal@example.test');
  git('config', 'user.name', 'tribunal test');
  await write(
    'src/divide.ts',
    'export function divide(a: number, b: number): number {\n  if (b === 0) throw new Error("zero");\n  return a / b;\n}\n',
  );
  await write(
    'src/use.ts',
    'import { divide } from "./divide";\nexport const half = (n: number) => divide(n, 2);\n',
  );
  git('add', '-A');
  git('commit', '-q', '-m', 'initial');
  await write(
    'src/divide.ts',
    'export function divide(a: number, b: number): number {\n  return a / b;\n}\n',
  );
  git('commit', '-qam', 'drop the zero guard');
  changeSha = git('rev-parse', 'HEAD');
});

afterEach(async () => {
  await fs.rm(repo, { recursive: true, force: true });
  await fs.rm(projectDir, { recursive: true, force: true });
});

interface Spawned {
  config: SubagentConfig;
  task?: string;
}

/** A Director whose judges answer from a script keyed by subagent name. */
function scriptedDirector(answer: (spawned: Spawned) => Partial<TaskResult> | Error) {
  const spawned = new Map<string, Spawned>();
  const byTask = new Map<string, string>();
  let n = 0;
  return {
    spawned,
    director: {
      spawn: async (config: SubagentConfig) => {
        const id = `sub-${++n}`;
        spawned.set(id, { config });
        return id;
      },
      assign: async (task: TaskSpec) => {
        const entry = spawned.get(task.subagentId!)!;
        entry.task = task.description;
        byTask.set(task.id, task.subagentId!);
        return task.id;
      },
      awaitTasks: async (ids: string[]) =>
        ids.map((id): TaskResult => {
          const subagentId = byTask.get(id)!;
          const reply = answer(spawned.get(subagentId)!);
          if (reply instanceof Error) throw reply;
          return {
            subagentId,
            taskId: id,
            status: 'success',
            iterations: 1,
            toolCalls: 0,
            durationMs: 5,
            usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120, costUsd: 0.001 },
            ...reply,
          };
        }),
      terminate: async () => undefined,
    },
  };
}

const config = {
  provider: 'alpha',
  model: 'reviewer-m',
  fallbackModels: ['beta/verifier-m'],
  fallbackAuto: false,
} as unknown as Config;

const candidatesReply = JSON.stringify({
  candidates: [
    {
      title: 'zero guard removed',
      file: 'src/divide.ts',
      line: 2,
      severity: 'high',
      category: 'contract',
      failure_scenario: SCENARIO,
      evidence: 'return a / b;',
    },
    {
      title: 'half overflows',
      file: 'src/use.ts',
      line: 2,
      severity: 'medium',
      category: 'bug',
      failure_scenario: 'half(Number.MAX_VALUE) is claimed to overflow, but division never does',
    },
    { title: 'vague worry', file: 'src/divide.ts', failure_scenario: 'might break' },
  ],
});

describe('runTribunalReview', () => {
  it('reviews, verifies independently, and keeps only claims the verifier upheld', async () => {
    const { director, spawned } = scriptedDirector(({ config: c }) =>
      c.name === 'tribunal-reviewer'
        ? { result: `Done.\n\`\`\`json\n${candidatesReply}\n\`\`\`` }
        : {
            result: JSON.stringify({
              verdicts: [
                { id: 'C1', verdict: 'confirmed', reason: 'no guard remains before a / b' },
                { id: 'C2', verdict: 'refuted', reason: 'float division saturates to Infinity' },
              ],
            }),
          },
    );
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-1',
      spec: { kind: 'commit', rev: changeSha },
    });

    expect(result.status).toBe('success');
    expect(result.candidates).toBe(2);
    expect(result.rejectedCandidates).toBe(1);
    expect(result.verdicts).toEqual({ confirmed: 1, plausible: 0, refuted: 1, unjudged: 0 });
    expect(result.findings.map((f) => [f.title, f.evidence?.tier, f.verification?.status])).toEqual(
      [['zero guard removed', 'confirmed', 'verified']],
    );

    const judges = [...spawned.values()];
    const reviewer = judges.find((j) => j.config.name === 'tribunal-reviewer')!;
    const verifier = judges.find((j) => j.config.name === 'tribunal-verifier')!;
    // The verifier runs on another provider and never sees the reviewer's reply.
    expect(reviewer.config).toMatchObject({
      provider: 'alpha',
      role: 'reviewer',
      tools: ['read', 'grep', 'glob'],
    });
    expect(verifier.config.provider).toBe('beta');
    expect(verifier.task).toContain(SCENARIO);
    expect(verifier.task).not.toContain('Done.');
    expect(verifier.task).not.toContain('half overflows' + ' ');
    // Both judges read the exported head, never the working tree.
    expect(reviewer.config.cwd).toBe(result.snapshot?.root);
    expect(result.snapshot?.kind).toBe('export');
    // The fleet only moves a judge's project root into a marked export: keep them in step.
    expect(isTribunalSnapshotRoot(result.snapshot!.root)).toBe(true);
    expect(reviewer.task).toContain('src/use.ts:2');
    expect(result.reviewerModel).toBe('alpha/reviewer-m');
    expect(result.verifierModel).toBe('beta/verifier-m');
    expect(result.markdown).toContain('[CONFIRMED] high · contract — zero guard removed');

    const report = await new JsonlReportStore(projectDir).get(result.reportId);
    expect(report).toMatchObject({ source: 'tribunal', reviewStatus: 'success', totalFindings: 1 });
    const stored = await new JsonlFindingStore(projectDir).list({ reportId: result.reportId });
    expect(stored.map((f) => f.source)).toEqual(['tribunal']);
  });

  it('records why a review failed instead of reporting a clean run', async () => {
    const { director } = scriptedDirector(() => new Error('provider exploded'));
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-2',
      spec: { kind: 'commit', rev: changeSha },
    });
    expect(result.status).toBe('failed');
    expect(result.failureReason).toContain('provider exploded');
    expect(result.markdown).toContain('not a clean bill of health');
    const report = await new JsonlReportStore(projectDir).get(result.reportId);
    expect(report).toMatchObject({ reviewStatus: 'failed' });
    expect(report?.failureReason).toContain('provider exploded');
  });

  it('treats a reply without the JSON contract as a failure', async () => {
    const { director } = scriptedDirector(() => ({ result: 'LGTM, ship it.' }));
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-3',
      spec: { kind: 'commit', rev: changeSha },
      persist: false,
    });
    expect(result.status).toBe('failed');
    expect(result.failureReason).toMatch(/without a candidates JSON/);
  });

  it('reports a dead verifier as unverified, never as a clean review', async () => {
    const { director } = scriptedDirector(({ config: c }) =>
      c.name === 'tribunal-reviewer' ? { result: candidatesReply } : new Error('verifier down'),
    );
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-4',
      spec: { kind: 'commit', rev: changeSha },
    });
    expect(result.status).toBe('unverified');
    expect(result.verdicts.unjudged).toBe(2);
    expect(result.findings).toEqual([]);
    expect(result.unjudged.map((c) => c.title)).toEqual(['zero guard removed', 'half overflows']);
    expect(result.failureReason).toMatch(/no verifier judged the 2 claim/);
    expect(result.markdown).toContain('**Not verified:**');
    expect(result.markdown).toContain('[UNVERIFIED] high — zero guard removed');
    expect(result.markdown).not.toContain('No defects survived');
    const report = await new JsonlReportStore(projectDir).get(result.reportId);
    expect(report).toMatchObject({ reviewStatus: 'failed' });
    expect(report?.failureReason).toMatch(/no verifier judged/);
    expect(report?.files).toEqual([{ path: 'src/divide.ts', status: 'modified' }]);
  });

  it('returns empty without spawning anything when nothing changed', async () => {
    const { director, spawned } = scriptedDirector(() => ({ result: '{}' }));
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-5',
      spec: { kind: 'session' },
    });
    expect(result.status).toBe('empty');
    expect(spawned.size).toBe(0);
  });

  it('stops before spawning when the caller has already cancelled', async () => {
    const { director, spawned } = scriptedDirector(() => ({ result: candidatesReply }));
    const controller = new AbortController();
    controller.abort();
    const result = await runTribunalReview({
      director,
      config,
      cwd: repo,
      projectDir,
      sessionId: 'sess-6',
      spec: { kind: 'commit', rev: changeSha },
      signal: controller.signal,
    });
    expect(result.status).toBe('aborted');
    expect(spawned.size).toBe(0);
  });
});
