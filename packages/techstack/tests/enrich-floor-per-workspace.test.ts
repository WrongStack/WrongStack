import { expect, it, vi } from 'vitest';
import { runEnrichPhase } from '../src/service/enrich-phase.js';
import type { DependencyObservation, Snapshot } from '../src/types.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));

const name = 'example.com/lib';
const row = (id: string, locked: string): DependencyObservation => ({
  id,
  workspaceId: id,
  ecosystem: 'go',
  name,
  requested: locked,
  locked,
  purl: `pkg:golang/${name}@${locked}`,
  sourceType: 'registry',
  direct: true,
  scope: 'runtime',
  status: 'unknown',
  evidence: [],
});
const advisory = (id: string, introduced: string, fixed: string) => ({
  id,
  affected: [
    {
      package: { name, ecosystem: 'Go' },
      ranges: [{ type: 'SEMVER', events: [{ introduced }, { fixed }] }],
    },
  ],
});

it('finds the fix of every release line when workspaces lock different ones', async () => {
  // Nine patches of the old line: more than one bounded lookup reads.
  const listed = [...Array.from({ length: 10 }, (_, i) => `v1.2.${i}`), 'v1.9.0', 'v1.10.0'];
  request.mockImplementation(async ({ method, path }) => {
    const body =
      method === 'POST'
        ? { results: [{ vulns: [{ id: 'floor-old' }] }, { vulns: [{ id: 'floor-new' }] }] }
        : path.endsWith('floor-old')
          ? advisory('floor-old', '0', '1.2.1')
          : path.endsWith('floor-new')
            ? advisory('floor-new', '1.9.0', '1.10.0')
            : path.endsWith('/list')
              ? listed.join('\n')
              : path.endsWith('.mod')
                ? 'go 1.20'
                : { Version: 'v1.10.0' };
    return {
      statusCode: 200,
      headers: {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    };
  });
  const snapshot: Snapshot = {
    id: 's',
    projectId: 'p',
    targetRoot: 'no-project-required',
    fingerprint: 'f',
    createdAt: '2026-01-01',
    workspaces: [],
    dependencies: [row('old', 'v1.2.0'), row('new', 'v1.9.0')],
    findings: [],
    depth: 'enrich',
    coverage: 'full',
    adapterVersion: '1',
  };
  const { dependencies } = await runEnrichPhase(snapshot, {
    forceRegistryRefresh: true,
    runtimes: { go: '1.22' },
  });
  expect(dependencies.map((dep) => dep.correctiveVersion)).toEqual(['v1.2.1', 'v1.10.0']);
});
