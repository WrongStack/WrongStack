import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { queryOsvBatch } from '../src/advisory/osv.js';
import type { DependencyObservation, Workspace } from '../src/types.js';

function makeDep(
  name: string,
  overrides: Partial<DependencyObservation> = {},
): DependencyObservation {
  return {
    id: `dep-${name}`,
    workspaceId: 'ws-1',
    name,
    ecosystem: 'npm',
    sourceType: 'registry',
    scope: 'runtime',
    requested: '^1.0.0',
    locked: '1.0.0',
    direct: true,
    status: 'current',
    purl: `pkg:npm/${name}@1.0.0`,
    evidence: [],
    ...overrides,
  };
}

it('covers native audit runner parse errors and non-zero exit codes', async () => {
  const { runPipAudit, runGoVulncheck, runComposerAudit } = await import(
    '../src/advisory/native-audit.js'
  );
  // 1. pip-audit corrupt json and non-zero exit
  const resPipBadJson = await runPipAudit('/fake/dir', async () => ({
    status: 0,
    stdout: '{ corrupt',
    stderr: '',
  }));
  expect(resPipBadJson.evidence.detail).toContain('Failed to parse pip-audit');
  const resPipExitErr = await runPipAudit('/fake/dir', async () => ({
    status: 2,
    stdout: '',
    stderr: 'pip-audit failure',
  }));
  expect(resPipExitErr.evidence.detail).toContain('pip-audit exited with code 2');

  // 2. govulncheck corrupt json, status 1, and exit error
  const resGoBadJson = await runGoVulncheck('/fake/dir', async () => ({
    status: 0,
    stdout: '{ corrupt',
    stderr: '',
  }));
  expect(resGoBadJson.evidence.detail).toContain('Failed to parse govulncheck');
  const resGoNoVulns = await runGoVulncheck('/fake/dir', async () => ({
    status: 1,
    stdout: '',
    stderr: '',
  }));
  // Exit 1 is a govulncheck error, not a clean scan.
  expect(resGoNoVulns.evidence.detail).toContain('govulncheck exited with code 1');
  const resGoExitErr = await runGoVulncheck('/fake/dir', async () => ({
    status: 2,
    stdout: '',
    stderr: 'govulncheck crash',
  }));
  expect(resGoExitErr.evidence.detail).toContain('govulncheck exited with code 2');

  // 3. composer audit corrupt json and exit error
  const resComposerBadJson = await runComposerAudit('/fake/dir', async () => ({
    status: 0,
    stdout: '{ corrupt',
    stderr: '',
  }));
  expect(resComposerBadJson.evidence.detail).toContain('Failed to parse composer audit');
  const resComposerExitErr = await runComposerAudit('/fake/dir', async () => ({
    status: 1,
    stdout: '',
    stderr: 'composer error',
  }));
  expect(resComposerExitErr.evidence.detail).toContain('composer audit exited with code 1');
});

it('covers status.ts version comparisons and constraint evaluations', async () => {
  const { compareVersions, classifyStatus } = await import('../src/policy/status.js');
  // Prerelease ties
  expect(compareVersions('1.0.0-alpha', '1.0.0-alpha')).toBe(0);
  expect(compareVersions('1.0.0-alpha.1', '1.0.0-alpha.1')).toBe(0);

  // ~ constraint with minor bump
  const depTilde = makeDep('pkg-tilde', { locked: '1.2.3', requested: '~1.2.0' });
  expect(classifyStatus(depTilde, { latestStable: '1.3.0' })).toBe('update_available_breaking');
  expect(classifyStatus(depTilde, { latestStable: '1.2.4' })).toBe('update_available_safe');

  // Exact pin breaking when major bump
  const depExact = makeDep('pkg-exact', { locked: '1.2.3', requested: '1.2.3' });
  expect(classifyStatus(depExact, { latestStable: '2.0.0' })).toBe('update_available_breaking');
  expect(classifyStatus(depExact, { latestStable: '1.2.4' })).toBe('update_available_safe');
});

it('covers client.ts nuget and packagist edge cases', async () => {
  const { lookupRegistry } = await import('../src/registry/client.js');
  const httpFetch = await import('../src/registry/http-fetch.js');

  // NuGet: stable version comparison ver > latestStable
  vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValueOnce({
    statusCode: 200,
    headers: {},
    body: JSON.stringify({ versions: ['1.0.0', '1.1.0', '2.0.0-beta'] }),
  });
  const nugetRes = await lookupRegistry('nuget', 'Newtonsoft.Json');
  expect(nugetRes?.latestStable).toBe('1.1.0');

  // Packagist: empty versions array
  vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValueOnce({
    statusCode: 200,
    headers: {},
    body: JSON.stringify({
      packages: { 'vendor/package': [] },
    }),
  });
  const composerRes = await lookupRegistry('composer', 'vendor/package');
  expect(composerRes?.latestStable).toBeUndefined();

  // lookupRegistryBatch with an erroring dep and invalidateRegistryCache
  const { lookupRegistryBatch, invalidateRegistryCache } = await import(
    '../src/registry/client.js'
  );
  vi.spyOn(httpFetch, 'requestWithRetry').mockRejectedValueOnce(new Error('Network error'));
  const batchRes = await lookupRegistryBatch('npm', ['failing-pkg-batch']);
  expect(batchRes.get('failing-pkg-batch')).toBeUndefined();

  // invalidateRegistryCache with and without names
  expect(invalidateRegistryCache('npm', ['failing-pkg-batch'])).toBeGreaterThanOrEqual(0);
  expect(invalidateRegistryCache('npm')).toBeGreaterThanOrEqual(0);
  expect(invalidateRegistryCache('unsupported-eco')).toBe(0);

  vi.restoreAllMocks();
});

it('covers realFs in rulebook.ts', async () => {
  const { loadRulebook } = await import('../src/policy/rulebook.js');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const os = await import('node:os');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techstack-rulebook-realfs-'));
  try {
    const wrongstackDir = path.join(tmpDir, '.wrongstack');
    fs.mkdirSync(wrongstackDir, { recursive: true });
    const rbPath = path.join(wrongstackDir, 'techstack.rulebook.json');
    fs.writeFileSync(
      rbPath,
      JSON.stringify({
        schemaVersion: '1',
        pinned: [
          {
            selector: { name: 'foo' },
            max: '<=2.0.0',
            reason: 'pin reason',
          },
        ],
      }),
    );
    // Call loadRulebook without passing io, so realFs.exists and realFs.readFile are used
    const res = await loadRulebook(tmpDir);
    expect(res.kind).toBe('loaded');

    // Also call loadRulebook on a non-existent dir to cover realFs.exists returning false
    const resMissing = await loadRulebook(path.join(tmpDir, 'does-not-exist'));
    expect(resMissing.kind).toBe('absent');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

it('covers sqlite.ts loadDatabaseSync error branch', async () => {
  const persistence = await import('@wrongstack/persistence');
  const { TechStackStore, _resetDatabaseSyncForTesting } = await import('../src/store/sqlite.js');

  _resetDatabaseSyncForTesting();
  const spy = vi.spyOn(persistence, 'loadRuntimeDatabaseSync').mockImplementationOnce(() => {
    throw new Error('SQLite not supported');
  });
  expect(() => new TechStackStore({ projectSlug: 'test-error-slug' })).toThrow(
    /SQLite not supported/,
  );

  _resetDatabaseSyncForTesting();
  vi.spyOn(persistence, 'loadRuntimeDatabaseSync').mockImplementationOnce(() => {
    throw 'non-error failure';
  });
  expect(() => new TechStackStore({ projectSlug: 'test-error-slug-str' })).toThrow(
    /non-error failure/,
  );

  _resetDatabaseSyncForTesting();
  spy.mockRestore();
});

it('covers license.ts AGPL branch', async () => {
  const { assessLicense } = await import('../src/policy/license.js');
  // A license string with agpl that is NOT in NETWORK_COPYLEFT_LICENSES set
  const agpl = assessLicense('custom-agpl-v3');
  expect(agpl.category).toBe('strong_copyleft');
  expect(agpl.isCopyleft).toBe(true);
});

it('covers misalignment.ts locked and requested undefined fallback', async () => {
  const { detectWorkspaceMisalignments } = await import('../src/policy/misalignment.js');
  const ws1 = {
    id: 'ws-1',
    ecosystem: 'npm',
    relativeRoot: '',
    manifests: [],
  } as unknown as Workspace;
  const ws2 = {
    id: 'ws-2',
    ecosystem: 'npm',
    relativeRoot: 'pkg2',
    manifests: [],
  } as unknown as Workspace;
  const deps = [
    makeDep('pkg-none', { workspaceId: 'ws-1', locked: undefined, requested: undefined }),
    makeDep('pkg-none', { workspaceId: 'ws-2', locked: '1.0.0', requested: '^1.0.0' }),
  ];
  const findings = detectWorkspaceMisalignments(deps, [ws1, ws2]);
  expect(findings.length).toBe(2);
  expect(findings[0]?.rationale).toContain('unknown');
});

it('covers resolver.ts satisfiesRange <= and < comparator branches', async () => {
  const { satisfiesRange } = await import('../src/policy/resolver.js');
  expect(satisfiesRange('1.0.0', { kind: 'comparator', op: '<=', version: '1.0.0' })).toBe(true);
  expect(satisfiesRange('0.9.0', { kind: 'comparator', op: '<=', version: '1.0.0' })).toBe(true);
  expect(satisfiesRange('1.1.0', { kind: 'comparator', op: '<=', version: '1.0.0' })).toBe(false);
  expect(satisfiesRange('0.9.0', { kind: 'comparator', op: '<', version: '1.0.0' })).toBe(true);
  expect(satisfiesRange('1.0.0', { kind: 'comparator', op: '<', version: '1.0.0' })).toBe(false);
});

it('covers osv.ts mapSeverity CVSS_V2 and lowercase database_specific branches', async () => {
  const httpFetch = await import('../src/registry/http-fetch.js');
  vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValueOnce({
    statusCode: 200,
    headers: {},
    body: JSON.stringify({
      results: [
        {
          vulns: [
            {
              id: 'V-V2',
              severity: [{ type: 'CVSS_V2', score: '7.5' }],
            },
            {
              id: 'V-LOW',
              database_specific: { severity: 'low' },
            },
            {
              id: 'V-MED',
              database_specific: { severity: 'medium' },
            },
          ],
        },
      ],
    }),
  });

  // Hydration is disabled: this test classifies stub-level severity
  // fields via mapSeverity (see the r26 note above).
  const res = await queryOsvBatch(['pkg:npm/test-v2@1.0.0'], {
    maxSeverityLookups: 0,
  });
  const advs = res.advisories.get('pkg:npm/test-v2@1.0.0');
  expect(advs?.[0]?.severity).toBe('high');
  expect(advs?.[1]?.severity).toBe('low');
  expect(advs?.[2]?.severity).toBe('medium');
  vi.restoreAllMocks();
});

it('covers client.ts host concurrency queue release when concurrency exceeds max', async () => {
  const { lookupRegistry, clearRegistryCache } = await import('../src/registry/client.js');
  const httpFetch = await import('../src/registry/http-fetch.js');
  clearRegistryCache();

  // Launch 5 concurrent lookups for npm
  let activeRequests = 0;
  let maxSeenActive = 0;

  vi.spyOn(httpFetch, 'requestWithRetry').mockImplementation(async () => {
    activeRequests++;
    if (activeRequests > maxSeenActive) maxSeenActive = activeRequests;
    await new Promise((resolve) => setTimeout(resolve, 30));
    activeRequests--;
    return {
      statusCode: 200,
      headers: {},
      body: JSON.stringify({ 'dist-tags': { latest: '1.0.0' } }),
    };
  });

  const promises = [
    lookupRegistry('npm', 'pkg-q-1'),
    lookupRegistry('npm', 'pkg-q-2'),
    lookupRegistry('npm', 'pkg-q-3'),
    lookupRegistry('npm', 'pkg-q-4'),
    lookupRegistry('npm', 'pkg-q-5'),
  ];

  const results = await Promise.all(promises);
  expect(results).toHaveLength(5);
  expect(maxSeenActive).toBeLessThanOrEqual(3);
  vi.restoreAllMocks();
});

it('covers http-fetch.ts timeout and abort listener cleanup', async () => {
  const http = await import('node:http');
  const { requestWithRetry } = await import('../src/registry/http-fetch.js');

  // Create a server that delays response to trigger timeout
  const server = http.createServer((_req, res) => {
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
    }, 150);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as any;
  const port = addr.port;

  try {
    // The port belongs in `port`, not smuggled into `path`. Written the
    // other way this request went to 127.0.0.1:80 with a path of
    // `/:<port>/test` — it never touched the server started above, and
    // whether it "passed" depended on what happened to be listening on
    // port 80 of the developer's machine (nothing on CI: connection
    // refused, which rejects and looks like the timeout under test).
    await expect(
      requestWithRetry({
        hostname: '127.0.0.1',
        port,
        path: '/test',
        timeoutMs: 20,
        maxAttempts: 1,
      }),
    ).rejects.toThrow(/timeout/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

it('covers native-audit.ts requirements.txt detection', async () => {
  const { runPipAudit } = await import('../src/advisory/native-audit.js');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const os = await import('node:os');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'techstack-pip-reqs-'));
  try {
    fs.writeFileSync(path.join(tmpDir, 'requirements.txt'), 'requests==2.25.0\n');
    let capturedArgs: readonly string[] = [];
    const res = await runPipAudit(tmpDir, async (_cmd, args) => {
      capturedArgs = args;
      return { status: 0, stdout: '[]', stderr: '' };
    });
    expect(capturedArgs).toContain('--requirement');
    expect(capturedArgs).toContain('requirements.txt');
    expect(res.advisories).toEqual([]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

it('covers resolver.ts pin evaluation when dep has neither locked nor installed (evaluates latestStable)', async () => {
  const { resolveDependency } = await import('../src/policy/resolver.js');
  const depLatest = makeDep('pkg-pin-latest', {
    locked: undefined,
    installed: undefined,
    latestStable: '1.5.0',
  });
  const rulebook = {
    schemaVersion: '1' as const,
    pinned: [{ selector: { name: 'pkg-pin-latest' }, max: '<=2.0.0' as any, reason: 'pin latest' }],
    banned: [],
    deferred: [],
    preferred: [],
  };
  const res = resolveDependency(depLatest, rulebook, new Date());
  expect(res.satisfies).toBe(true);
  expect(res.detail).toContain('latestStable');
});

it('covers client.ts cache expiration and trimming eviction', async () => {
  const { lookupRegistry, clearRegistryCache } = await import('../src/registry/client.js');
  const httpFetch = await import('../src/registry/http-fetch.js');
  clearRegistryCache();

  // Mock requestWithRetry to return successful metadata
  const request = vi.spyOn(httpFetch, 'requestWithRetry').mockResolvedValue({
    statusCode: 200,
    headers: {},
    body: JSON.stringify({ 'dist-tags': { latest: '1.0.0' } }),
  });

  await lookupRegistry('npm', 'expiring-pkg');
  expect(request).toHaveBeenCalledTimes(1);
  // A fresh entry is served from cache.
  await lookupRegistry('npm', 'expiring-pkg');
  expect(request).toHaveBeenCalledTimes(1);
  // Past the TTL the entry is dropped and fetched again.
  const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 25 * 60 * 60 * 1000);
  await lookupRegistry('npm', 'expiring-pkg');
  nowSpy.mockRestore();
  expect(request).toHaveBeenCalledTimes(2);

  // Populate past the 512-entry cap: the oldest entries are evicted.
  clearRegistryCache();
  request.mockClear();
  for (let i = 0; i <= 515; i++) {
    await lookupRegistry('npm', `pkg-cache-${i}`);
  }
  expect(request).toHaveBeenCalledTimes(516);
  await lookupRegistry('npm', 'pkg-cache-515'); // newest: still cached
  expect(request).toHaveBeenCalledTimes(516);
  await lookupRegistry('npm', 'pkg-cache-0'); // oldest: evicted → refetch
  expect(request).toHaveBeenCalledTimes(517);

  vi.restoreAllMocks();
});

it('covers defaultRulebookFileSystem stat and exists', async () => {
  const { defaultRulebookFileSystem } = await import('../src/policy/rulebook.js');
  const filePath = fileURLToPath(import.meta.url);
  const stats = await defaultRulebookFileSystem.stat(filePath);
  expect(stats.size).toBeGreaterThan(0);
  const exists = await defaultRulebookFileSystem.exists(filePath);
  expect(exists).toBe(true);
});

it('covers status.ts compareVersions identical prereleases', async () => {
  const { compareVersions } = await import('../src/policy/status.js');
  expect(compareVersions('1.0.0-alpha', '1.0.0-alpha')).toBe(0);
  expect(compareVersions('1.0.0-beta.1', '1.0.0-beta.1')).toBe(0);
  expect(compareVersions('1.0.0-alpha', '1.0.0-alpha.1')).toBe(-1);
});
