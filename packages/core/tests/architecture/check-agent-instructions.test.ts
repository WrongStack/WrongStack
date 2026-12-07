import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkInstructionText,
  checkTrackedWrongstackPaths,
  MAX_AGENT_INSTRUCTION_BYTES,
} from '../../../../scripts/check-agent-instructions.mjs';

const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));

describe('executable agent-instruction guards', () => {
  it('blocks `bun test` via bunfig.toml preload so agents use Vitest', () => {
    const result = spawnSync('bun', ['test', '--dry-run'], {
      cwd: repoRoot,
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(result.status).not.toBe(0);
    expect(`${result.stdout}\n${result.stderr}`).toContain('Do not run `bun test` directly');
  });

  it('rejects oversized agent instructions, legacy pnpm/node commands, and drifting counts', () => {
    const oversized = 'a'.repeat(MAX_AGENT_INSTRUCTION_BYTES + 1);
    expect(checkInstructionText('AGENTS.md', oversized)).toEqual([
      expect.stringContaining('exceeds byte budget'),
    ]);

    const legacy = 'Run `pnpm test` and `node scripts/check-lint-warnings.mjs`.';
    expect(checkInstructionText('AGENTS.md', legacy)).toEqual([
      expect.stringContaining('legacy pnpm/npx/node command'),
    ]);

    const drifting = 'Evaluate 116 Bundled Skills + 38 Workspace Extensions.';
    expect(checkInstructionText('AGENTS.md', drifting)).toEqual([
      expect.stringContaining('hardcoded drifting skill/extension count'),
    ]);

    expect(
      checkInstructionText('AGENTS.md', '# Minimal\nUse `bun run test` and `bun run lint`.\n'),
    ).toEqual([]);
  });

  it('rejects committed .wrongstack/AGENTS.md, .wrongstack/agents, or .wrongstack/skills prose dumps', () => {
    expect(
      checkTrackedWrongstackPaths([
        '.wrongstack/project.json',
        '.wrongstack/atlas/ATLAS.md',
        '.wrongstack/skill-suggest-eval.jsonl',
        '.wrongstack/AGENTS.md',
        '.wrongstack/agents/executor/consolidated.md',
        '.wrongstack/skills/shadow-agent/SKILL.md',
      ]),
    ).toHaveLength(3);
  });

  it('runs check-i18n-completeness including placeholder parity cleanly', () => {
    const result = spawnSync('bun', [path.join(repoRoot, 'scripts/check-i18n-completeness.mjs')], {
      cwd: repoRoot,
      encoding: 'utf8',
      windowsHide: true,
    });
    expect(result.status).toBe(0);
  });

  it('keeps CLI PROJECT_SAFE_FIELDS in exact parity with core IN_PROJECT_ALLOWED_KEYS', () => {
    const stripComments = (source: string) =>
      source.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    const menu = stripComments(
      readFileSync(path.join(repoRoot, 'packages/cli/src/settings-menu.ts'), 'utf8'),
    );
    const policy = stripComments(
      readFileSync(
        path.join(repoRoot, 'packages/core/src/storage/config-loader/in-project-policy.ts'),
        'utf8',
      ),
    );
    const safeKeys = [
      ...(menu.match(/const PROJECT_SAFE_FIELDS = new Set\(\[([\s\S]*?)\]\);/)?.[1] ?? '').matchAll(
        /'([^']+)'/g,
      ),
    ].map((m) => m[1]);
    const allowedKeys = [
      ...(
        policy.match(/const IN_PROJECT_ALLOWED_KEYS[^=]*=\s*new Set\(\[([\s\S]*?)\]\);/)?.[1] ?? ''
      ).matchAll(/'([^']+)'/g),
    ].map((m) => m[1]);
    const deniedKeys = new Set(
      [
        ...(
          policy.match(/const KNOWN_DENIED_IN_PROJECT[^=]*=\s*\[([\s\S]*?)\];/)?.[1] ?? ''
        ).matchAll(/key:\s*'([^']+)'/g),
      ].map((m) => m[1]),
    );

    expect(safeKeys.length).toBeGreaterThan(0);
    expect(safeKeys.filter((k) => deniedKeys.has(k))).toEqual([]);
    expect([...new Set(safeKeys)].sort()).toEqual([...new Set(allowedKeys)].sort());
  });
});
