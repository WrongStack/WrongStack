import type { Tool } from '@wrongstack/contracts/types/tool';
import { describe, expect, it } from 'vitest';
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
    expect(registry.disabledMeta('read')?.reason).toBe('auto-thinned');
    expect(registry.disabledMeta('read')?.caller).toBe('previous-boot');
    expect(registry.disabledMeta('bash')?.reason).toBe('user');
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
    registry.disable('read', 'user');
    registry.disable('bash', 'user', { caller: 'pipeline' });
    const list = registry.listDisabled();
    const byName = new Map(list.map((entry) => [entry.tool.name, entry]));
    expect(byName.get('read')?.meta.reason).toBe('user');
    expect(byName.get('bash')?.meta.reason).toBe('user');
    expect(byName.get('bash')?.meta.caller).toBe('pipeline');
  });
});
