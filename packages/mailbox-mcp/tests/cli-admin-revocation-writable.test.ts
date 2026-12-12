import { describe, expect, it } from 'vitest';
import { parseArgs } from '../src/main.js';
import { selectMailboxMcpTools } from '../src/policy.js';

describe('mailbox-mcp parseArgs --admin/--writable privilege tiering (F3157)', () => {
  it('does not leak writable privilege when --admin is revoked via --admin=false', () => {
    const parsed = parseArgs(
      ['--project-root', '.', '--actor', 'bot', '--admin', '--admin=false'],
      {},
    );
    expect(parsed.admin).toBe(false);
    expect(parsed.writable).toBe(false);
    expect(selectMailboxMcpTools(parsed).map((t) => t.name)).not.toContain('mailbox_manage');
  });

  it('preserves explicit --writable across --admin=false and keeps --admin implying writable', () => {
    const explicit = parseArgs(
      ['--project-root', '.', '--actor', 'bot', '--writable', '--admin', '--admin=false'],
      {},
    );
    expect(explicit.admin).toBe(false);
    expect(explicit.writable).toBe(true);

    const adminOverrides = parseArgs(
      ['--project-root', '.', '--actor', 'bot', '--admin', '--writable=false'],
      {},
    );
    expect(adminOverrides.admin).toBe(true);
    expect(adminOverrides.writable).toBe(true);
  });
});
