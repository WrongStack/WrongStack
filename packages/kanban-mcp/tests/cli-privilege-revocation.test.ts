import { describe, expect, it } from 'vitest';
import { createKanbanMcpToolHost } from '../src/adapter.js';
import { parseArgs } from '../src/main.js';

describe('kanban-mcp parseArgs privilege revocation (F3160)', () => {
  it('revokes both writable and destructive on --destructive --writable=false', async () => {
    const parsed = parseArgs(['--project-root', '.', '--destructive', '--writable=false'], {});
    expect(parsed.writable).toBe(false);
    expect(parsed.destructive).toBe(false);

    const host = createKanbanMcpToolHost('.', {
      writable: parsed.writable,
      destructive: parsed.destructive,
      dependencies: { executeKanban: async () => ({ ok: true }) } as never,
    });
    const tools = (await host.listTools()).map((t) => t.name);
    expect(tools).not.toContain('kanban_manage');
    expect(tools).not.toContain('kanban_destructive');
  });

  it('does not leak implied writable on --destructive --destructive=false while preserving explicit --writable', () => {
    const revoked = parseArgs(['--project-root', '.', '--destructive', '--destructive=false'], {});
    expect(revoked.writable).toBe(false);
    expect(revoked.destructive).toBe(false);

    const explicit = parseArgs(
      ['--project-root', '.', '--writable', '--destructive', '--destructive=false'],
      {},
    );
    expect(explicit.writable).toBe(true);
    expect(explicit.destructive).toBe(false);

    const regranted = parseArgs(['--project-root', '.', '--writable=false', '--destructive'], {});
    expect(regranted.writable).toBe(true);
    expect(regranted.destructive).toBe(true);
  });
});
