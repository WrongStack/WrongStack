import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ReportGenerator } from '../src/report-generator.js';
import { SkillGenerator } from '../src/skill-generator.js';

describe('Wave 13B security-scanner regressions (F1207-F1208)', () => {
  it('F1207: SkillGenerator ignores Object.prototype keys in severityThreshold', () => {
    const res = new SkillGenerator({ severityThreshold: 'toString' as never }).generate({
      stack: 'nodejs',
      packageManager: 'npm',
      manifestFile: 'package.json',
      dependencies: [],
      projectPath: '',
    } as never);
    expect(res.patterns.length).toBeGreaterThan(0);
  });

  it('F1208: ReportGenerator handles Object.prototype severity values without throwing', async () => {
    const outDir = mkdtempSync(join(tmpdir(), 'ws-f1208-test-'));
    try {
      await expect(
        new ReportGenerator({
          outputDir: outDir,
          format: 'markdown',
          groupBySeverity: true,
        }).generate({
          timestamp: '2026-01-01T00:00:00.000Z',
          projectRoot: '/repo',
          techStack: {
            stack: 'nodejs',
            packageManager: 'npm',
            manifestFile: 'package.json',
            dependencies: [],
            projectPath: '/repo',
          },
          scannedFiles: 1,
          scanDurationMs: 5,
          summary: { critical: 0, high: 1, medium: 0, low: 0, total: 1 },
          findings: [
            {
              id: 'f1',
              title: 'Test',
              severity: 'toString',
              category: 'secrets',
              file: 'a.ts',
              line: 1,
              description: 'd',
              remediation: 'r',
            },
          ],
          errors: [],
        } as never),
      ).resolves.toBeDefined();
    } finally {
      rmSync(outDir, { recursive: true, force: true });
    }
  });
});
