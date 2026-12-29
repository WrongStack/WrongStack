import { execFileSync } from 'node:child_process';
import { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

it('produces the same staged evidence as refreshing both baselines then rescanning', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'wrongstack-evidence-'));
  try {
    const scripts = path.resolve(import.meta.dirname, '../../../../scripts');
    const checker = path.join(root, 'scripts/check-architecture-health.mjs');
    await cp(path.join(scripts, 'lib'), path.join(root, 'scripts/lib'), { recursive: true });
    await copyFile(path.join(scripts, 'check-architecture-health.mjs'), checker);
    const put = async (file: string, value: string) => {
      const target = path.join(root, file);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, value);
    };
    await put('packages/core/package.json', '{"name":"@fixture/core"}');
    await put('packages/core/src/sample/index.ts', 'export const current = 1;\n// big\n');
    await put(
      'architecture/registry.json',
      JSON.stringify({
        scope: { workspaceRoots: ['packages'], excludedPaths: [] },
        sourceExtensions: ['.ts'],
        coreAreas: {},
        testProjects: [],
      }),
    );
    await put('architecture/exceptions.json', '{}');
    const run = (...args: string[]) =>
      execFileSync(process.execPath, [checker, ...args], {
        cwd: root,
        timeout: 10_000,
        windowsHide: true,
      });
    const generate = async (combined: boolean) => {
      await put('architecture/hotspots.json', '{"thresholdLines":2,"files":{}}');
      await put('architecture/test-only-exports.json', '{"files":{"old.ts":["gone"]}}');
      if (combined) run('--write-staged-evidence');
      else {
        run('--write-hotspot-baseline');
        run('--write', '--report-only');
      }
      const read = (file: string) => readFile(path.join(root, file), 'utf8');
      const report = JSON.parse(await read('docs/reports/architecture-health-current.json'));
      const markdown = await read('docs/reports/architecture-health-current.md');
      return {
        report: { ...report, generatedAt: null },
        markdown: markdown.replaceAll(report.generatedAt, '<time>'),
        hotspots: await read('architecture/hotspots.json'),
        exports: await read('architecture/test-only-exports.json'),
      };
    };
    const actual = await generate(true);
    expect(actual).toEqual(await generate(false));
    expect(actual.report.errors).toContainEqual(expect.stringContaining('unclassified Core'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 40_000);
