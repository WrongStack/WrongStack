import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AgoraLedger } from '../src/agora/ledger.js';
import { exportTree } from '../src/agora/private-export.js';
import { prepareSharedCommit } from '../src/agora/shared-git.js';
import { AgoraWork } from '../src/agora/work.js';

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function initOriginAndShared(prefix: string) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), prefix));
  const origin = path.join(base, 'origin.git');
  const shared = path.join(base, 'shared');
  await fs.mkdir(shared);
  git(shared, ['init', '-b', 'main']);
  git(shared, ['init', '--bare', '-b', 'main', origin]);
  git(shared, ['config', 'user.email', 'a@test']);
  git(shared, ['config', 'user.name', 'A']);
  git(shared, ['config', 'commit.gpgsign', 'false']);
  await fs.writeFile(path.join(shared, 'a.txt'), 'v0\n');
  git(shared, ['add', '.']);
  git(shared, ['commit', '-m', 'init']);
  git(shared, ['remote', 'add', 'origin', origin]);
  git(shared, ['push', '-u', 'origin', 'main']);
  return { base, origin, shared };
}

describe('agora shared-git & export push regressions', () => {
  it('prepares a private-export candidate even when shared HEAD lags origin/main on the same path', async () => {
    const { base, origin, shared } = await initOriginAndShared('agora-f902-');
    const peer = path.join(base, 'peer');
    git(base, ['clone', origin, peer]);
    git(peer, ['config', 'user.email', 'b@test']);
    git(peer, ['config', 'user.name', 'B']);
    git(peer, ['config', 'commit.gpgsign', 'false']);
    await fs.writeFile(path.join(peer, 'a.txt'), 'v1\n');
    git(peer, ['add', 'a.txt']);
    git(peer, ['commit', '-m', 'peer update']);
    git(peer, ['push', 'origin', 'main']);
    const tip = git(peer, ['rev-parse', 'HEAD']);

    const exported = await exportTree(shared, new AbortController().signal);
    try {
      await fs.writeFile(path.join(exported.root, 'a.txt'), 'v2\n');
      const prepared = await prepareSharedCommit({
        cwd: shared,
        paths: ['a.txt'],
        source: { root: exported.root, tree: exported.tree },
        message: 'update a from export',
        branch: 'main',
        cacheDir: path.join(base, 'cache'),
      });
      expect(prepared.baseSha).toBe(tip);
      expect(prepared.sha).toMatch(/^[0-9a-f]{40}$/);
    } finally {
      await fs.rm(path.dirname(exported.root), { recursive: true, force: true }).catch(() => {});
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  });

  it('retains the pushed candidate in export mode when lease_release fails so retry can release it', async () => {
    const { base, shared } = await initOriginAndShared('agora-f903-');
    try {
      const ledger = new AgoraLedger(path.join(base, 'state'), 'run-retry', shared);
      let releaseCalls = 0;
      const mesh = async (tool: string, args: Record<string, unknown>) => {
        if (tool === 'lease_acquire') return { lease_id: `lease:${JSON.stringify(args['paths'])}` };
        if (tool === 'lease_release') {
          releaseCalls += 1;
          if (releaseCalls === 1) throw new Error('transient');
          return { ok: true };
        }
        return { ok: true };
      };
      const work = new AgoraWork(shared, ledger, mesh, () => 'leader');
      const sig = new AbortController().signal;
      const ctx = {} as Parameters<ReturnType<AgoraWork['tool']>['execute']>[1];
      const call = (input: unknown) => work.tool().execute(input, ctx, { signal: sig });

      await call({ action: 'claim', cardId: 'card-1' });
      await call({ action: 'export' });
      await call({ action: 'lease', path: 'a.txt' });
      await work.inExport(['a.txt'], (root) => fs.writeFile(path.join(root, 'a.txt'), 'v1\n'));
      const prep = (await call({ action: 'prepare', message: 'edit a' })) as { sha: string };

      const push1 = (await call({ action: 'push', sha: prep.sha })) as {
        outstandingLeases: string[];
      };
      expect(push1.outstandingLeases).toEqual(['a.txt']);

      const push2 = (await call({ action: 'push', sha: prep.sha })) as {
        outstandingLeases: string[];
      };
      expect(push2.outstandingLeases).toEqual([]);
      expect(Object.keys((await ledger.read()).leases)).toEqual([]);
    } finally {
      await fs.rm(base, { recursive: true, force: true }).catch(() => {});
    }
  }, 120_000);
});
