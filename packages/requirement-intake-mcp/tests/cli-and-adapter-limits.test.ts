import { describe, expect, it } from 'vitest';
import { createRequirementIntakeMcpToolHost } from '../src/adapter.js';
import { main, parseArgs } from '../src/main.js';

describe('requirement-intake-mcp CLI and adapter limits', () => {
  it('handles --help before tokenMissing in main()', async () => {
    const code = await main(['--token', '--help']);
    expect(code).toBe(0);
  });

  it('refuses repeated --token with missing value instead of keeping earlier token', () => {
    const missing = parseArgs(['--token', 'old', '--token'], {});
    expect(missing.tokenMissing).toBe(true);
    expect(missing.httpToken).toBeUndefined();
    const blank = parseArgs(['--token', 'old', '--token='], {});
    expect(blank.tokenMissing).toBe(true);
    expect(blank.httpToken).toBeUndefined();
  });

  it('rejects non-decimal --port literals and resets port to 0 on invalid subsequent port', () => {
    expect(parseArgs(['--port', '0x10'], {}).httpPort).toBe(0);
    expect(parseArgs(['--port', '1e3'], {}).httpPort).toBe(0);
    expect(parseArgs(['--port=-0'], {}).httpPort).toBe(0);
    expect(parseArgs(['--port', '8080', '--port', '99999'], {}).httpPort).toBe(0);
  });

  it('rejects invalid opts.actor containing NUL bytes at construction time', () => {
    expect(() => createRequirementIntakeMcpToolHost('/tmp/proj', { actor: 'agent\0evil' })).toThrow(
      /actor/i,
    );
  });

  it('preserves string AbortSignal.reason in throwIfAborted', async () => {
    const host = createRequirementIntakeMcpToolHost('/tmp/proj', {
      writable: true,
      dependencies: {
        service: {
          listIntakes: async () => [],
          createIntake: async () => {
            throw new Error('unreached');
          },
          submitIntake: async () => {
            throw new Error('unreached');
          },
        } as never,
        resolveProjectId: async () => 'proj_alpha',
      },
    });
    const ac = new AbortController();
    ac.abort('user navigated away');
    const res = await host.callTool(
      'requirement_intake_submit',
      { request: 'hello' },
      { signal: ac.signal },
    );
    expect(res.isError).toBe(true);
    expect(String(res.content)).toContain('user navigated away');
  });

  it('advertises minItems: 1 for LIST_SCHEMA.properties.statuses', async () => {
    const host = createRequirementIntakeMcpToolHost('/tmp/proj', {
      dependencies: {
        service: { listIntakes: async () => [] } as never,
        resolveProjectId: async () => 'proj_alpha',
      },
    });
    const tools = await host.listTools();
    const statuses = (
      tools[0]?.inputSchema as { properties?: Record<string, { minItems?: number }> }
    )?.properties?.['statuses'];
    expect(statuses?.minItems).toBe(1);
  });
});
