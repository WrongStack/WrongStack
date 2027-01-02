import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { budgetForRole } from '../src/collab-agent-tasks.js';
import { ConsensusProtocol } from '../src/consensus-protocol.js';
import { buildDelegationResultExcerpt } from '../src/delegation/delegation-results.js';
import { DirectorBudgetPolicy } from '../src/director/director-budget-policy.js';
import { recordToolFileAuthor } from '../src/file-author-tracker.js';
import { FleetNotifier } from '../src/fleet-notifier.js';
import { verifyMailboxCredential } from '../src/mailbox-credential-store.js';
import {
  emptySubagentModelPlan,
  normalizeSubagentModelPlan,
} from '../src/session-subagent-models.js';

describe('Wave 12B coordination regressions (F1160-F1163, F1165-F1168)', () => {
  it('F1160: verifyMailboxCredential fails closed on invalid expiresAt or NaN now', () => {
    const secret = 'super-secret';
    const credId = 'cred-1';
    const verifierKey = crypto.createHash('sha256').update(secret).digest();
    const verifier = crypto.createHmac('sha256', verifierKey).update(credId).digest('hex');
    const cred = {
      credentialId: credId,
      agentId: 'a1',
      status: 'active' as const,
      issuedAt: '2026-01-01T00:00:00.000Z',
      expiresAt: '2020-01-01T00:00:00.000Z',
      verifier,
      verifierAlgorithm: 'hmac-sha256' as const,
    };
    expect(
      verifyMailboxCredential(
        { ...cred, expiresAt: 'not-a-date' } as never,
        secret,
        Date.parse('2026-06-01T00:00:00.000Z'),
      ).valid,
    ).toBe(false);
    expect(verifyMailboxCredential(cred as never, secret, Number.NaN).valid).toBe(false);
  });

  it('F1161: recordToolFileAuthor ignores Object.prototype keys like toString', () => {
    let called = 0;
    const res = recordToolFileAuthor(
      { cwd: '/tmp/ws' } as never,
      { name: 'toString', ok: true, writeTargets: ['a.ts'] },
      's1',
      async () => {
        called++;
      },
    );
    expect(res).toBeUndefined();
    expect(called).toBe(0);
  });

  it('F1162: budgetForRole ignores Object.prototype keys in budgetOverrides and defaults', () => {
    const host = { options: { budgetOverrides: {} } } as never;
    const budget = budgetForRole.call(host, 'toString');
    expect(typeof budget.maxIterations).toBe('number');
    expect(budget.maxIterations).toBeGreaterThan(0);
  });

  it('F1163: emptySubagentModelPlan handles NaN and normalizeSubagentModelPlan protects __proto__', () => {
    expect(emptySubagentModelPlan(Number.NaN).slots.length).toBeGreaterThan(0);
    const raw = JSON.parse(
      '{"roles":{"__proto__":{"model":"gpt-5"},"coder":{"model":"claude"}}}',
    ) as unknown;
    const norm = normalizeSubagentModelPlan(raw);
    expect(norm.roles).toBeDefined();
    expect(Object.getPrototypeOf(norm.roles!)).toBe(Object.prototype);
    expect(Object.hasOwn(norm.roles!, '__proto__')).toBe(true);
  });

  it('F1165: FleetNotifier does not poison cache with stale discover() after setProjectRoot()', async () => {
    let resolveFirst!: (val: Array<{ url: string; token?: string }>) => void;
    let callNum = 0;
    const notifier = new FleetNotifier({
      baseDir: '/tmp/unused',
      projectRoot: '/proj-a',
      post: async () => {},
    });
    (notifier as unknown as { discover: () => Promise<Array<{ url: string }>> }).discover = () => {
      callNum++;
      if (callNum === 1) {
        return new Promise((r) => {
          resolveFirst = r;
        });
      }
      return Promise.resolve([{ url: 'http://127.0.0.1:2222/proj-b' }]);
    };
    const p1 = notifier.endpoints();
    notifier.setProjectRoot('/proj-b');
    resolveFirst([{ url: 'http://127.0.0.1:1111/proj-a' }]);
    await p1;
    const afterSwitch = await notifier.endpoints();
    notifier.dispose();
    expect(afterSwitch).toEqual(['http://127.0.0.1:2222/proj-b']);
  });

  it('F1166: ConsensusProtocol never approves with 0 votes when quorumFraction is 0', () => {
    const proto = new ConsensusProtocol({
      graph: {} as never,
      voters: [
        { agentId: 'proposer', agentName: 'Proposer', role: 'dev', weight: 1 },
        { agentId: 'rev1', agentName: 'Rev1', role: 'reviewer', weight: 1 },
      ],
      rules: { quorumFraction: 0, approvalFraction: 0.6 },
    });
    const res = (
      proto as unknown as {
        _resolve: (
          id: string,
          votes: unknown[],
          eligible: string[],
        ) => { outcome: string; quorumMet: boolean };
      }
    )._resolve('chg-1', [], ['rev1']);
    expect(res.quorumMet).toBe(false);
    expect(res.outcome).toBe('quorum_not_met');
  });

  it('F1167: DirectorBudgetPolicy suppresses stale setImmediate extend() after dispose()', async () => {
    let extendedAfterDispose = false;
    let denied = 0;
    const handlers: Record<string, (p: unknown) => void> = {};
    const policy = new DirectorBudgetPolicy({
      fleet: {
        filter: (ev: string, fn: (p: unknown) => void) => {
          handlers[ev] = fn;
          return () => {};
        },
        emit: () => {},
      } as never,
      maxBudgetExtensions: 2,
      maxFleetCostUsd: 100,
      usage: { snapshot: () => ({ total: { cost: 0 } }) } as never,
      recordExtension: () => {},
    } as never);
    policy.start();
    handlers['tool.executed']?.({ subagentId: 's1' });
    handlers['budget.threshold_reached']?.({
      subagentId: 's1',
      taskId: 't1',
      payload: {
        kind: 'timeout',
        limit: 1000,
        used: 1000,
        extend: () => {
          extendedAfterDispose = true;
        },
        deny: () => {
          denied += 1;
        },
      },
    });
    policy.dispose();
    await new Promise((r) => setImmediate(r));
    expect(extendedAfterDispose).toBe(false);
    // The subagent waits for an answer, so a dropped extension must be a refusal.
    expect(denied).toBe(1);
  });

  it('grants a timeout extension when the extension count is unlimited', async () => {
    const handlers: Record<string, (p: unknown) => void> = {};
    const policy = new DirectorBudgetPolicy({
      fleet: {
        filter: (ev: string, fn: (p: unknown) => void) => {
          handlers[ev] = fn;
          return () => {};
        },
        emit: () => {},
      } as never,
      maxBudgetExtensions: Number.POSITIVE_INFINITY,
      maxFleetCostUsd: 100,
      usage: { snapshot: () => ({ total: { cost: 0 } }) } as never,
      recordExtension: () => {},
    } as never);
    policy.start();
    const answers: string[] = [];
    handlers['budget.threshold_reached']?.({
      subagentId: 's1',
      taskId: 't1',
      payload: {
        kind: 'timeout',
        limit: 1000,
        used: 1000,
        extend: () => answers.push('extend'),
        deny: () => answers.push('deny'),
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    policy.dispose();
    expect(answers).toEqual(['extend']);
  });

  it('F1168: buildDelegationResultExcerpt returns empty string for maxChars <= 0', () => {
    expect(buildDelegationResultExcerpt({ result: 'abcdef' } as never, 0)).toBe('');
    expect(buildDelegationResultExcerpt({ result: 'abcdef' } as never, -5)).toBe('');
  });
});
