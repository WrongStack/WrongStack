import { beforeEach, describe, expect, it, vi } from 'vitest';

const requestWithRetry = vi.hoisted(() => vi.fn());
vi.mock('../src/registry/http-fetch.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/http-fetch.js')>()),
  requestWithRetry,
}));
vi.mock('../src/registry/client.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/registry/client.js')>()),
  lookupRegistry: vi.fn(async () => ({
    latestStable: '1.0.0',
    license: 'MIT',
    source: 'npm',
    retrievedAt: '2026-01-01T00:00:00.000Z',
  })),
}));

import { queryOsvBatch } from '../src/advisory/osv.js';
import { runEnrichPhase } from '../src/service/enrich-phase.js';

const ok = (body: unknown) => ({ statusCode: 200, headers: {}, body: JSON.stringify(body) });
type Call = { method?: string; path?: string };

/** An OSV that knows `count` advisories; the last one is critical. */
function osv(prefix: string, count: number, failing: readonly string[] = []) {
  const ids = Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);
  requestWithRetry.mockImplementation(async ({ method, path }: Call) => {
    if (method === 'POST') return ok({ results: [{ vulns: ids.map((id) => ({ id })) }] });
    const id = String(path).split('/').at(-1) ?? '';
    if (failing.includes(id)) return { statusCode: 500, headers: {}, body: '' };
    const severity = id === ids.at(-1) ? 'CRITICAL' : 'LOW';
    return ok({ id, summary: `Hole ${id}`, database_specific: { severity } });
  });
}

const dependency = (name: string) => ({
  id: `dep-${name}`,
  workspaceId: 'root',
  ecosystem: 'npm' as const,
  name,
  locked: '1.0.0',
  installed: '1.0.0',
  purl: `pkg:npm/${name}@1.0.0`,
  direct: true,
  sourceType: 'registry' as const,
  status: 'unknown' as const,
  evidence: [],
});

const enrich = (...names: string[]) =>
  runEnrichPhase({
    id: 's',
    projectId: 'p',
    targetRoot: '/repo',
    createdAt: '2026-01-01T00:00:00.000Z',
    adapterVersion: '1',
    fingerprint: 'fp',
    workspaces: [],
    dependencies: names.map(dependency),
    findings: [],
    coverage: {},
  } as never);

beforeEach(() => {
  requestWithRetry.mockReset();
});

describe('advisories in the report', () => {
  it('rates every advisory, not only the first 25', async () => {
    osv('MANY', 40);
    const { advisories } = await queryOsvBatch(['pkg:npm/many@1.0.0']);
    const found = advisories.get('pkg:npm/many@1.0.0') ?? [];
    expect(found).toHaveLength(40);
    expect(found.at(-1)).toMatchObject({ severity: 'critical', summary: 'Hole MANY-40' });
    expect(found.filter((advisory) => advisory.severity === 'info')).toEqual([]);
  });

  it('says when an advisory could not be rated', async () => {
    osv('PART', 2, ['PART-1']);
    const { advisories, evidence } = await queryOsvBatch(['pkg:npm/part@1.0.0']);
    expect(advisories.get('pkg:npm/part@1.0.0')?.[0]?.summary).toContain('severity is unknown');
    expect(evidence.detail).toContain('severity unknown for 1 advisories');
  });

  it('gives the finding the worst severity and names the worst advisories first', async () => {
    osv('FIND', 7);
    const { findings } = await enrich('find');
    const finding = findings.find((item) => item.type === 'vulnerability');
    expect(finding?.severity).toBe('critical');
    expect(finding?.rationale).toMatch(
      /^7 known security advisories: FIND-7 \(critical\): Hole FIND-7; /,
    );
    expect(finding?.rationale).toMatch(/; and 2 more$/);
  });

  it('does not present packages as clean when the lookup failed', async () => {
    requestWithRetry.mockRejectedValue(new Error('getaddrinfo ENOTFOUND api.osv.dev'));
    const { findings } = await enrich('one', 'two');
    expect(findings.filter((item) => item.id === 'finding-advisory-lookup-failed')).toEqual([
      expect.objectContaining({
        type: 'investigate',
        rationale:
          'Security advisories could not be checked for 2 packages: getaddrinfo ENOTFOUND api.osv.dev',
      }),
    ]);
  });
});
