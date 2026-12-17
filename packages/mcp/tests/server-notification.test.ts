import { EventBus } from '@wrongstack/contracts/kernel';
import type { Logger } from '@wrongstack/contracts/types';
import { ToolRegistry } from '@wrongstack/core/registry';
import { describe, expect, it, vi } from 'vitest';
import { MCPClient } from '../src/client.js';
import { MCPRegistry } from '../src/registry.js';

const silentLog = {
  error: () => {},
  warn: () => {},
  info: () => {},
  debug: () => {},
  trace: () => {},
  child: () => silentLog,
} as never as Logger;

function stdioClient(): MCPClient {
  return new MCPClient({
    protocolMode: 'legacy',
    name: 'mesh',
    transport: 'stdio',
    command: 'fixture',
  });
}

function onLineOf(client: MCPClient): (line: string) => void {
  return (client as never as { onLine: (line: string) => void }).onLine.bind(client);
}

function notification(method: string, params?: unknown): string {
  return JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) });
}

describe('stdio transport: notifications the protocol layer does not handle', () => {
  it('passes them on with the method and raw params', () => {
    const client = stdioClient();
    const seen = vi.fn();
    client.addServerNotificationListener(seen);
    const onLine = onLineOf(client);

    onLine(notification('notifications/agora/unread', { unread: 2, notice_id: 'n1' }));
    expect(seen).toHaveBeenCalledWith('mesh', 'notifications/agora/unread', {
      unread: 2,
      notice_id: 'n1',
    });
  });

  it('keeps handled methods, requests and odd methods out of the pass-through', () => {
    const client = stdioClient();
    const seen = vi.fn();
    client.addServerNotificationListener(seen);
    const onLine = onLineOf(client);

    onLine(notification('notifications/message', { level: 'info', data: 'x' }));
    onLine(notification('notifications/progress', { progressToken: 1, progress: 1 }));
    onLine(notification('sampling/createMessage', {}));
    onLine(notification(`notifications/${'x'.repeat(200)}`, {}));
    // Responses have an id and never reach notification dispatch.
    onLine(JSON.stringify({ jsonrpc: '2.0', id: 99, result: {} }));
    expect(seen).not.toHaveBeenCalled();

    client.removeServerNotificationListener(seen);
    onLine(notification('notifications/agora/unread', { unread: 1 }));
    expect(seen).not.toHaveBeenCalled();
  });

  it('isolates a throwing listener', () => {
    const client = stdioClient();
    const second = vi.fn();
    client.addServerNotificationListener(() => {
      throw new Error('boom');
    });
    client.addServerNotificationListener(second);
    onLineOf(client)(notification('notifications/agora/unread', { unread: 1 }));
    expect(second).toHaveBeenCalledOnce();
  });
});

describe('MCPRegistry.subscribeServerNotifications', () => {
  it('delivers with the configured server name, only for known servers', () => {
    const reg = new MCPRegistry({
      toolRegistry: new ToolRegistry(),
      events: new EventBus(),
      log: silentLog,
    });
    const internals = reg as never as {
      servers: Map<string, unknown>;
      addCatalogListeners: (client: Record<string, (fn: unknown) => void>) => void;
    };
    internals.servers.set('agora-mesh', { cfg: { name: 'agora-mesh' } });
    const registered: unknown[] = [];
    internals.addCatalogListeners({
      addResourcesChangedListener: vi.fn(),
      addPromptsChangedListener: vi.fn(),
      addServerNotificationListener: (fn) => registered.push(fn),
    });
    const notify = registered[0] as (name: string, method: string, params: unknown) => void;

    const seen = vi.fn();
    const off = reg.subscribeServerNotifications(seen);
    notify('agora-mesh', 'notifications/agora/unread', { unread: 3 });
    notify('stranger', 'notifications/agora/unread', { unread: 9 });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen).toHaveBeenCalledWith('agora-mesh', 'notifications/agora/unread', { unread: 3 });

    off();
    notify('agora-mesh', 'notifications/agora/unread', { unread: 4 });
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
