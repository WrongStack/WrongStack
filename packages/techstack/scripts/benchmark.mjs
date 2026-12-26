import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pythonAdapter } from '../src/adapters/python.ts';
import { toCycloneDX, toSpdx } from '../src/sbom.ts';
import { generateReport } from '../src/service/report-generator.ts';
import { TrendStore } from '../src/trend.ts';

const base = resolve(import.meta.dirname, '../../../.temp_files');
mkdirSync(base, { recursive: true });
const root = mkdtempSync(join(base, 'techstack-bench-'));
const workspace = {
  id: 'w',
  ecosystem: 'python',
  relativeRoot: '.',
  confidence: 1,
  coverage: 'full',
  manifests: ['requirements.txt'],
  lockfiles: [],
};
const inventory = () => pythonAdapter.inventory(workspace, { projectRoot: root });
async function measure(operation) {
  const values = [];
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    await operation();
    values.push(performance.now() - start);
  }
  return +values.sort((a, b) => a - b)[1].toFixed(2);
}
try {
  console.log(process.platform, process.arch, process.version, 'median of 3, ms');
  for (const count of [50, 500, 2000, 10000, 50000]) {
    writeFileSync(
      join(root, 'requirements.txt'),
      Array.from({ length: count }, (_, i) => `pkg_${i}==1.0.0`).join('\n'),
    );
    const dependencies = await inventory();
    assert.equal(dependencies.length, count);
    const snapshot = {
      id: 's',
      targetRoot: root,
      projectId: 'bench',
      adapterVersion: '1',
      fingerprint: 'f',
      coverage: 'full',
      createdAt: '2026-01-01T00:00:00Z',
      depth: 'inventory',
      workspaces: [workspace],
      dependencies,
      findings: [],
    };
    const history = new TrendStore({
      listSnapshots: () => [snapshot, { ...snapshot, id: 't', createdAt: '2026-01-02T00:00:00Z' }],
    });
    const metrics = {
      count,
      inventory: await measure(async () => assert.equal((await inventory()).length, count)),
      report: await measure(() => generateReport(snapshot)),
      sboms: await measure(() => {
        assert.equal(toSpdx(snapshot).packages.length, count);
        assert.equal(toCycloneDX(snapshot).components.length, count);
      }),
      history: await measure(() =>
        assert.equal(history.analyze('bench').dependencies.length, count),
      ),
      bytes: Buffer.byteLength(JSON.stringify(snapshot)),
      peakKiB: process.resourceUsage().maxRSS,
    };
    console.log(JSON.stringify(metrics));
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
