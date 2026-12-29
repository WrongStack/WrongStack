import { expect, it, vi } from 'vitest';

vi.mock('../src/registry/http-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry: vi.fn(async ({ body }: { body?: string }) => ({
    statusCode: 200,
    headers: {},
    body: JSON.stringify({
      results: (JSON.parse(body ?? '{}').queries ?? []).map(() => ({})),
    }),
  })),
}));
vi.mock('../src/registry/client.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/client.js')>()),
  lookupRegistry: vi.fn(async (_ecosystem: string, name: string) => ({
    latestStable: '2.0.0',
    license: 'MIT',
    deprecated: name === 'dead' ? true : undefined,
    source: 'npm',
    retrievedAt: '2026-01-01T00:00:00.000Z',
  })),
}));

import { runEnrichPhase } from '../src/service/enrich-phase.js';
import type { DependencyObservation } from '../src/types.js';

const row = (workspaceId: string, name: string, direct: boolean, locked = '1.0.0') =>
  ({
    id: `${workspaceId}-${name}@${locked}`,
    workspaceId,
    ecosystem: 'npm',
    name,
    locked,
    requested: direct ? `^${locked}` : undefined,
    purl: `pkg:npm/${name}@${locked}`,
    direct,
    scope: direct ? 'runtime' : 'transitive',
    sourceType: 'registry',
    status: 'unknown',
    evidence: [],
  }) as DependencyObservation;

it('reports defects of transitive packages, not their age or their several versions', async () => {
  const result = await runEnrichPhase({
    id: 's',
    projectId: 'p',
    targetRoot: '/repo',
    createdAt: '2026-01-01T00:00:00.000Z',
    adapterVersion: '1',
    fingerprint: 'fp',
    workspaces: [],
    dependencies: [
      row('a', 'direct', true),
      row('a', 'old', false),
      row('b', 'old', false, '1.1.0'),
      row('a', 'dead', false),
    ],
    findings: [],
    coverage: 'full',
  });
  const found = (name: string) =>
    result.findings.filter((item) => item.dependencyId.includes(`-${name}@`));
  expect(found('direct')).not.toEqual([]);
  expect(found('old')).toEqual([]);
  expect(found('dead').map((item) => item.type)).toEqual(['deprecated']);
  // The row itself still says that a newer version exists.
  expect(result.dependencies[1]?.latestStable).toBe('2.0.0');
});
