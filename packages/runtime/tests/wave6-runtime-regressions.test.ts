import { describe, expect, it } from 'vitest';
import { parseAdrMarkdown } from '../src/portable-commands/adr-docs-import.js';
import { formatSessionTreeAscii } from '../src/portable-commands/tree.js';

describe('Wave 6 runtime regressions (F1053, F1054)', () => {
  it('F1053: parseAdrMarkdown caps constraints even when source path exceeds cap', () => {
    const md = `# Test\n\n## Context\nCtx\n\n## Decision\nDec\n\n## Constraints\n- ${'x'.repeat(500)}\n`;
    const res = parseAdrMarkdown(md, `${'a/'.repeat(200)}adr.md`);
    expect(res.proposal?.constraints?.[0]?.length ?? 999).toBeLessThanOrEqual(400);
  });

  it('F1054: formatSessionTreeAscii does not resolve Object.prototype for foldedIntoBranchId', () => {
    const out = formatSessionTreeAscii({
      activeBranchId: 'main',
      rootBranchId: 'main',
      branches: {
        main: {
          id: 'main',
          name: 'main',
          parentBranchId: null,
          status: 'active',
          forkSeq: 0,
          createdAt: '2026-01-01T00:00:00Z',
          lastActivityAt: '2026-01-01T00:00:00Z',
          turnCount: 1,
        },
        b1: {
          id: 'b1',
          name: 'feat',
          parentBranchId: 'main',
          status: 'folded',
          foldedIntoBranchId: 'constructor',
          forkSeq: 1,
          createdAt: '2026-01-01T00:00:00Z',
          lastActivityAt: '2026-01-01T00:00:00Z',
          turnCount: 1,
        },
      },
    } as never);
    expect(out).toContain('folded → constructor');
  });
});
