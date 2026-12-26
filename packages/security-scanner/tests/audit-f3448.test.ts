import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SecurityScanner } from '../src/scanner.js';
import { SkillGenerator } from '../src/skill-generator.js';

describe('Round 7 security-scanner audit regression (F3448)', () => {
  it('detects special-char secrets and ignores trailing // test comments while suppressing placeholder values', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3448-test-'));
    try {
      const file = join(dir, 'app.ts');
      writeFileSync(
        file,
        [
          'const password = "Super$ecret!123";',
          'const apiKey = "ghp_123456789012345678901234567890123456"; // test',
          'const exampleKey = "example_placeholder_123456";',
          'const password = "${DB_PASSWORD}"; const token = "{{ci_token}}";',
        ].join('\n'),
        'utf8',
      );
      const stack = {
        stack: 'nodejs' as const,
        frameworks: [],
        packageManager: 'npm' as const,
        configFiles: [],
        hasTests: false,
        hasCi: false,
        confidence: 1,
      };
      const skill = new SkillGenerator().generate(stack as never);
      const result = await new SecurityScanner().scan(dir, skill, stack as never);
      const lines = new Set(
        result.findings.filter((f) => f.patternId === 'hardcoded-secrets').map((f) => f.line),
      );
      expect(lines.has(1)).toBe(true);
      expect(lines.has(2)).toBe(true);
      expect(lines.has(3)).toBe(false);
      expect(lines.has(4)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
