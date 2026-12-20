import { fileURLToPath } from 'node:url';
import { EventBus } from '@wrongstack/contracts/kernel';
import { DefaultLogger } from '@wrongstack/core/infrastructure';
import { ToolRegistry } from '@wrongstack/core/registry';
import { expect, it, vi } from 'vitest';
import { MCPClient } from '../src/client.js';
import { negotiateProtocolVersion } from '../src/constants.js';
import { discoverMcp } from '../src/manage.js';
import { MCPRegistry } from '../src/registry.js';

it.each(['2025-03-26', '2025-06-18', '2025-11-25', '2024-11-05'])(
  'echoes supported initialize version %s',
  (version) => expect(negotiateProtocolVersion(version)).toBe(version),
);
it('does not publish an empty catalog when a stdio tool server fails discovery', async () => {
  const client = new MCPClient({
    name: 'sdk',
    requireToolCatalog: true,
    transport: 'stdio',
    command: 'node',
    args: [fileURLToPath(new URL('./sdk-peer.mjs', import.meta.url)), '--fail-list'],
  });
  try {
    await expect(client.connect()).rejects.toThrow(/tools\/list/);
    expect(client.getState()).toBe('failed');
  } finally {
    await client.close();
  }
}, 15000);

it('negotiates with an independent SDK server, receives progress and refreshes in place', async () => {
  const client = new MCPClient({
    name: 'sdk',
    transport: 'stdio',
    command: 'node',
    args: [fileURLToPath(new URL('./sdk-peer.mjs', import.meta.url))],
  });
  const progress = vi.fn();
  client.addProgressListener(progress);
  try {
    await client.connect();
    expect(client.getServerMetadata()?.protocolVersion).toBe('2025-11-25');
    expect(client.listTools()[0]?.description).toBe('revision 1');
    expect(await client.callTool('probe', {})).toMatchObject({
      content: [{ type: 'text', text: 'received' }],
    });
    expect(progress).toHaveBeenCalledWith(
      'sdk',
      expect.objectContaining({ progress: 1, total: 2 }),
    );
    expect((await client.callTool('probe', { fail: true })).isError).toBe(true);
    await client.refreshTools();
    expect(client.listTools()[0]?.description).toBe('revision 2');
  } finally {
    await client.close();
  }
}, 15000);

it('refreshes an SDK catalog without changing the connection, activation or model exposure', async () => {
  const events = new EventBus();
  const changed = vi.fn();
  const activity = vi.fn();
  events.on('mcp.catalog.changed', changed);
  events.on('mcp.activity', activity);
  const registry = new MCPRegistry({
    toolRegistry: new ToolRegistry(),
    events,
    lazyMode: true,
    log: new DefaultLogger({ stderr: false }),
  });
  try {
    await registry.start({
      name: 'sdk',
      transport: 'stdio',
      command: 'node',
      args: [fileURLToPath(new URL('./sdk-peer.mjs', import.meta.url))],
    });
    const before = await registry.ensureConnected('sdk');
    expect(registry.toolVisibility('sdk')).toMatchObject({
      source: 'live',
      registered: 0,
      providerVisible: 0,
    });
    expect(await discoverMcp('sdk', { registry, configPath: '' })).toMatchObject({
      ok: true,
      state: 'connected',
    });
    expect(await registry.ensureConnected('sdk')).toBe(before);
    expect(registry.describeTools('sdk')?.[0]?.description).toBe('revision 2');
    expect(changed).toHaveBeenCalledWith({ name: 'sdk', kind: 'tools' });
    registry.activateServer('sdk');
    expect(registry.toolVisibility('sdk')?.registered).toBe(1);
    await before.callTool('probe', {});
    expect(activity).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'sdk', text: expect.stringContaining('1/2') }),
    );
    expect(activity).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'sdk', text: expect.stringContaining('ready') }),
    );
    registry.deactivateServer('sdk');
    expect(registry.toolVisibility('sdk')?.registered).toBe(0);
  } finally {
    await registry.stopAll();
  }
}, 15000);
