import { describe, expect, it } from 'vitest';
import { createMCPServerOperationState } from '../src/operations.js';
import { MCPRegistry } from '../src/registry.js';
import type { ServerSlot } from '../src/registry-slots.js';

const log = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return log;
  },
} as never;

describe('MCPRegistry.forget tool cleanup (F743)', () => {
  it('unregisters active server tools and closes client without touching sibling servers', () => {
    const registered = new Map<string, unknown>();
    const toolRegistry = {
      register(tool: { name: string }) {
        registered.set(tool.name, tool);
      },
      unregister(name: string) {
        registered.delete(name);
      },
      listForProvider() {
        return [...registered.values()];
      },
    } as never;

    const registry = new MCPRegistry({ toolRegistry, events: { emit() {} } as never, log });
    let closed = false;
    const servers = (registry as unknown as { servers: Map<string, ServerSlot> }).servers;

    registered.set('mcp__a__ping', { name: 'mcp__a__ping' });
    registered.set('mcp__b__ping', { name: 'mcp__b__ping' });

    const slotA = {
      cfg: { name: 'srv-a', transport: 'stdio', command: 'echo' },
      state: 'connected',
      client: {
        close: async () => {
          closed = true;
        },
        removeExitListener() {},
        removeDisconnectListener() {},
        removeToolsChangedListener() {},
      },
      toolNames: ['mcp__a__ping'],
      lazyTools: [{ name: 'mcp__a__ping' }],
      attempts: 1,
      reconnectPending: true,
      reconnectCycles: 0,
      lazy: false,
      lastUsed: Date.now(),
      registeredLazy: false,
      operations: createMCPServerOperationState(),
    } as unknown as ServerSlot;

    const slotB = {
      ...slotA,
      cfg: { name: 'srv-b', transport: 'stdio', command: 'echo' },
      client: {
        close: async () => {},
        removeExitListener() {},
        removeDisconnectListener() {},
        removeToolsChangedListener() {},
      },
      toolNames: ['mcp__b__ping'],
      lazyTools: [{ name: 'mcp__b__ping' }],
      operations: createMCPServerOperationState(),
    } as unknown as ServerSlot;

    servers.set('srv-a', slotA);
    servers.set('srv-b', slotB);

    registry.forget('srv-a');

    expect(closed).toBe(true);
    expect(registered.has('mcp__a__ping')).toBe(false);
    expect(registered.has('mcp__b__ping')).toBe(true);
    expect(slotA.toolNames).toEqual([]);
    expect(slotA.state).toBe('disconnected');
    expect(slotA.reconnectPending).toBe(false);
  });
});
