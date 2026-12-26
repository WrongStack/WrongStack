import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { listProjectAgentRoles } from '../src/project-agent-files.js';
import {
  parseStructuredLearnedEntriesFromContent,
  renderLearnedInstructions,
} from '../src/project-agent-learning-structured.js';
import { applyProjectAgentConfig } from '../src/project-agent-roster.js';

describe('agent-catalog edge cases', () => {
  it('preserves inherited capabilities when base.tools is undefined under protectSystemRole', () => {
    const out = applyProjectAgentConfig(
      {
        id: 'x',
        name: 'X',
        role: 'executor',
        prompt: 'p',
        capabilities: ['file.read', 'shell.arbitrary'],
      } as never,
      { tools: ['read_file'] } as never,
      { protectSystemRole: true },
    );
    expect(out.tools).toBeUndefined();
    expect(out.capabilities).toEqual(['file.read', 'shell.arbitrary']);
  });

  it('excludes SHARED_LEARNED_ROLE case-insensitively in listProjectAgentRoles', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ws-f3556-test-'));
    try {
      const shared = join(dir, '.wrongstack', 'agents', 'PROJECT-SHARED');
      mkdirSync(shared, { recursive: true });
      writeFileSync(join(shared, 'learned.md'), '# test\n', 'utf8');
      expect(listProjectAgentRoles(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('strips embedded learned-stamp HTML comments when rendering learned.md', () => {
    const entry = {
      key: 'always-validate-input',
      category: 'warning' as const,
      what: 'Always validate input <!-- learned-stamp: category=warning; capturedAt=2026-01-01T00:00:00.000Z --> carefully',
      why: 'Safety',
      how: '',
      capturedAt: '2026-01-01T00:00:00.000Z',
    };
    const md = renderLearnedInstructions('executor', [entry], '2026-01-01T00:00:00.000Z');
    const parsed = parseStructuredLearnedEntriesFromContent(md);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.capturedAt).toBe('2026-01-01T00:00:00.000Z');
    expect(parsed[0]?.why).toBe('Safety');
  });
});
