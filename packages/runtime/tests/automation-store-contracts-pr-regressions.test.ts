import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validateJobSpec } from '../src/automation/contracts.js';
import { AutomationPullRequests } from '../src/automation/pull-request.js';
import { AutomationStore } from '../src/automation/store.js';

describe('runtime automation store, contracts, and pull-request regressions', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('does not self-link continuationRunId when enqueueCIRepair shares context and payloadHash with source (F3113)', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'automation-f3113-'));
    try {
      const store = new AutomationStore(dir);
      const job = await store.add({
        name: 'ci-job',
        projectRoot: dir,
        image: 'node:22-slim',
        prompt: 'fix tests',
        envNames: [],
        yolo: false,
        timeoutMs: 60_000,
        enabled: true,
        verification: { commands: [['echo', 'ok']], timeoutMs: 60_000 },
      });
      const hash = 'a'.repeat(64);
      const source = await store.enqueue(job.id, 'github', 'd1', 'org/repo#1', 'ctx', 1000, hash);
      const claimed = await store.claim('w1', 1001);
      await store.finish(
        claimed!.id,
        claimed!.leaseId!,
        {
          status: 'completed',
          result: {
            exitCode: 0,
            patch: null,
            summary: 'ok',
            validation: { status: 'passed', evidence: [] },
          } as never,
        },
        1002,
      );

      const repair = await store.enqueueCIRepair(source.id, 'ctx', hash);
      expect(repair.id).not.toBe(source.id);
      expect(repair.continuationRunId).toBe(source.id);
      await expect(store.snapshot()).resolves.toBeDefined();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects non-string github.secretEnv and github.repository in validateJobSpec (F3114)', () => {
    const baseSpec = {
      name: 'gh-job',
      projectRoot: '/tmp/repo',
      image: 'node:22-slim',
      prompt: 'review',
      envNames: [],
      yolo: false,
      timeoutMs: 60_000,
      enabled: true,
      verification: { commands: [['echo', 'ok']], timeoutMs: 60_000 },
    };

    expect(() =>
      validateJobSpec({
        ...baseSpec,
        github: { repository: 'org/repo', events: ['push'] } as never,
      }),
    ).toThrow(/Invalid GitHub automation trigger/);
    expect(() =>
      validateJobSpec({
        ...baseSpec,
        github: { repository: 'org/repo', secretEnv: null, events: ['push'] } as never,
      }),
    ).toThrow(/Invalid GitHub automation trigger/);
    expect(() =>
      validateJobSpec({
        ...baseSpec,
        github: { repository: null, secretEnv: 'GH_SECRET', events: ['push'] } as never,
      }),
    ).toThrow(/Invalid GitHub automation trigger/);
  });

  it('validates top-level commit sha on /status even when statuses array is empty (F3115)', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'automation-f3115-'));
    const runId = 'run-1';
    const commit = 'a'.repeat(40);
    try {
      fs.mkdirSync(path.join(root, 'runs', runId), { recursive: true });
      fs.writeFileSync(
        path.join(root, 'runs', runId, 'pull-request.json'),
        JSON.stringify({
          plan: { repository: 'owner/repo', base: 'main', branch: 'wrongstack/automation/run-1' },
          receipt: { number: 7, commit },
          ci: null,
        }),
      );
      vi.stubEnv('GITHUB_TOKEN', 'proof-token');
      vi.stubGlobal('fetch', async (url: string | URL | Request) => {
        const route = String(url);
        if (route.endsWith('/pulls/7')) {
          return Response.json({
            number: 7,
            state: 'open',
            draft: true,
            head: {
              sha: commit,
              ref: 'wrongstack/automation/run-1',
              repo: { full_name: 'owner/repo' },
            },
            base: { ref: 'main', repo: { full_name: 'owner/repo' } },
          });
        }
        if (route.includes('/check-runs?')) {
          return Response.json({
            total_count: 1,
            check_runs: [
              { id: 1, name: 'ci', status: 'completed', conclusion: 'success', head_sha: commit },
            ],
          });
        }
        if (route.includes('/status?')) {
          return Response.json({
            sha: 'b'.repeat(40),
            state: 'pending',
            total_count: 0,
            statuses: [],
          });
        }
        throw new Error(`unexpected route: ${route}`);
      });

      const store = { directory: root, snapshot: async () => ({ runs: [{ id: runId }] }) };
      await expect(new AutomationPullRequests(store as never).check(runId)).rejects.toThrow(
        'CI status is invalid',
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
