import type { Tool } from '@wrongstack/contracts/types/tool';
import { describe, expect, it, vi } from 'vitest';
import { ToolRegistry } from '../../src/registry/tool-registry.js';

const makeTool = (name: string, description = `${name} tool`): Tool => ({
  name,
  description,
  mutating: false,
  inputSchema: { type: 'object', properties: {} },
  execute: async () => ({ output: `${name} ok` }),
  permission: 'auto',
  category: 'test',
});

function makeRegistry(names: string[]): ToolRegistry {
  const registry = new ToolRegistry();
  for (const name of names) registry.register(makeTool(name));
  return registry;
}

describe('ToolRegistry.applyDisabledMeta', () => {
  it('restores audit-trail metadata for previously-disabled tools', () => {
    const registry = makeRegistry(['read', 'bash']);
    registry.applyDisabled(['read', 'bash']);
    registry.applyDisabledMeta({
      read: { reason: 'auto-thinned', at: 1234, caller: 'previous-boot' },
      bash: { reason: 'user', at: 5678 },
    });
    expect(registry.disabledMeta('read')).toStrictEqual({
      reason: 'auto-thinned',
      at: 1234,
      caller: 'previous-boot',
    });
    expect(registry.disabledMeta('bash')).toStrictEqual({ reason: 'user', at: 5678 });
  });

  it('lets the user bring back a tool an earlier version thinned', () => {
    const registry = makeRegistry(['read']);
    registry.applyDisabled(['read']);
    registry.applyDisabledMeta({ read: { reason: 'auto-thinned', at: 1, caller: 'boot' } });
    expect(registry.get('read')).toBeUndefined();
    expect(registry.enable('read')).toBe(true);
    expect(registry.get('read')?.name).toBe('read');
  });

  it('ignores entries whose names are not currently disabled', () => {
    const registry = makeRegistry(['read']);
    // Disable 'read' first so it exists in the map; 'ghost' is never registered.
    registry.applyDisabled(['read']);
    const count = registry.applyDisabledMeta({
      read: { reason: 'user', at: 1 },
      ghost: { reason: 'auto-thinned', at: 2, caller: 'pipeline' },
    });
    expect(count).toBe(1);
  });
});

describe('ToolRegistry.listDisabled with audit trail', () => {
  it('returns reason + at + caller for every disabled tool', () => {
    const registry = makeRegistry(['read', 'bash', 'grep']);
    const now = vi.spyOn(Date, 'now');
    try {
      now.mockReturnValue(1000);
      registry.disable('read', 'user');
      now.mockReturnValue(2000);
      registry.disable('bash', 'user', { caller: 'pipeline' });
    } finally {
      now.mockRestore();
    }
    const byName = new Map(registry.listDisabled().map(({ tool, meta }) => [tool.name, meta]));
    expect(byName.get('read')).toStrictEqual({ reason: 'user', at: 1000 });
    expect(byName.get('bash')).toStrictEqual({ reason: 'user', at: 2000, caller: 'pipeline' });
  });
});
