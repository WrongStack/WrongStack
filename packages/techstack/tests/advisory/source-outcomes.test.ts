import { afterEach, expect, it, vi } from 'vitest';
import { runNpmAudit } from '../../src/advisory/native-audit.js';
import { cargoSeverity } from '../../src/advisory/native-audit-command.js';
import { runDotnetAudit } from '../../src/advisory/native-audit-go-composer-dotnet.js';
import { queryOsvBatch } from '../../src/advisory/osv.js';

const request = vi.hoisted(() => vi.fn());
vi.mock('../../src/registry/http-fetch.js', async (original) => ({
  ...(await original<typeof import('../../src/registry/http-fetch.js')>()),
  requestWithRetry: request,
}));
afterEach(() => {
  request.mockReset();
});
const reply = (data: unknown) => ({ body: JSON.stringify(data), headers: {}, statusCode: 200 });
it('distinguishes an npm audit tool failure from a clean audit', async () => {
  const report = await runNpmAudit('.', () => ({
    stdout: JSON.stringify({ error: { code: 'ENOLOCK', summary: 'Missing lock' } }),
    stderr: '',
    status: 1,
  }));
  expect(report.evidence.detail).toContain('ENOLOCK');
});
it('retains one advisory per resolved .NET version across frameworks', async () => {
  const pkg = {
    id: 'Demo',
    resolvedVersion: '1.0.0',
    vulnerabilities: [{ advisoryurl: 'https://example.org/GHSA-abcd-efgh-1234', severity: 'high' }],
  };
  const result = await runDotnetAudit('.', () => ({
    stdout: JSON.stringify({
      projects: [
        {
          frameworks: [
            { topLevelPackages: [pkg] },
            { transitivePackages: [pkg, { ...pkg, resolvedVersion: '1.1.0' }] },
          ],
        },
      ],
    }),
    stderr: '',
    status: 0,
  }));
  expect(result.advisories.map((a) => a.id)).toEqual([
    'GHSA-abcd-efgh-1234',
    'GHSA-abcd-efgh-1234',
  ]);
});
it.each([
  ['AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N', 'high'],
  ['AV:N/AC:L/PR:N/UI:N/S:U/C:L/I:N/A:N', 'medium'],
  ['AV:L/AC:H/PR:H/UI:R/S:U/C:L/I:N/A:N', 'low'],
  ['AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:N', 'info'],
])('uses vector severity %s', (vector, expected) =>
  expect(cargoSeverity(`CVSS:3.1/${vector}`)).toBe(expected),
);
it('keeps stubs on detail transport errors but propagates cancellation', async () => {
  const purl = 'pkg:npm/sample@1.2.3';
  const result = reply({ results: [{ vulns: [{ id: 'offline' }] }] });
  request.mockResolvedValueOnce(result).mockRejectedValueOnce(new Error('offline'));
  expect((await queryOsvBatch([purl])).advisories.get(purl)?.[0]?.id).toBe('offline');
  request
    .mockResolvedValueOnce(result)
    .mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'));
  await expect(queryOsvBatch([purl])).rejects.toMatchObject({ name: 'AbortError' });
});
it('bounds cached detail records while keeping all batch identities', async () => {
  const purl = 'pkg:npm/example@1.0.0';
  const vulns = Array.from({ length: 2049 }, (_, i) => ({ id: `cache-${i}` }));
  request.mockImplementation(async ({ method, path }) =>
    method === 'POST'
      ? reply({ results: [{ vulns }] })
      : reply({ id: path.split('/').at(-1), summary: 'test' }),
  );
  expect(
    (await queryOsvBatch([purl], { maxSeverityLookups: vulns.length })).advisories.get(purl),
  ).toHaveLength(vulns.length);
  request.mockClear();
  await queryOsvBatch([purl], { maxSeverityLookups: 1 });
  expect(request).toHaveBeenCalledTimes(2);
});
