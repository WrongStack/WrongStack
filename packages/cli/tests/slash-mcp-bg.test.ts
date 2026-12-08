import { defaultMcpBackgroundCalls } from '@wrongstack/mcp';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMcpSlashCommand } from '../src/slash-commands/mcp.js';

describe('/mcp bg slash subcommand', () => {
  afterEach(() => {
    defaultMcpBackgroundCalls.clear();
  });

  it('reports empty state, lists backgrounded calls, and inspects completed/failed results', async () => {
    const cmd = buildMcpSlashCommand({} as never);

    const empty = await cmd.run('bg', {} as never);
    expect(empty?.message).toContain('No backgrounded MCP tool calls');

    const rec1 = defaultMcpBackgroundCalls.register({
      serverName: 'srv',
      toolName: 'deep_scan',
      qualifiedName: 'mcp__srv__deep_scan',
      startedAt: Date.now() - 1500,
    });
    const rec2 = defaultMcpBackgroundCalls.register({
      serverName: 'srv',
      toolName: 'flaky_op',
      qualifiedName: 'mcp__srv__flaky_op',
      startedAt: Date.now() - 800,
    });
    defaultMcpBackgroundCalls.complete(rec1.id, 'scan found 0 vulnerabilities');
    defaultMcpBackgroundCalls.fail(rec2.id, 'connection reset');

    const listed = await cmd.run('background', {} as never);
    expect(listed?.message).toContain('Background MCP calls (2)');
    expect(listed?.message).toContain(rec1.id);
    expect(listed?.message).toContain('mcp__srv__deep_scan');

    const detailOk = await cmd.run(`bg ${rec1.id}`, {} as never);
    expect(detailOk?.message).toContain('[completed]');
    expect(detailOk?.message).toContain('scan found 0 vulnerabilities');

    const detailErr = await cmd.run(`bg ${rec2.id}`, {} as never);
    expect(detailErr?.message).toContain('[failed]');
    expect(detailErr?.message).toContain('connection reset');

    const missing = await cmd.run('bg mcp_bg_999', {} as never);
    expect(missing?.message).toContain('No background MCP call found');
  });
});
