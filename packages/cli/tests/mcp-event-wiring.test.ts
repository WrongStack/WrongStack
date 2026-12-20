import { EventBus } from '@wrongstack/contracts/kernel';
import { expect, it, vi } from 'vitest';
import { wireEventWiring } from '../src/boot/event-wiring.js';
import { createTeardownEventRegistrar } from '../src/cli-main-helpers.js';

function setup(tuiOwnsScreen = false) {
  const events = new EventBus();
  const teardown: (() => void)[] = [];
  const renderer = {
    write: vi.fn(),
    writeInfo: vi.fn(),
    writeWarning: vi.fn(),
    isSilent: vi.fn(() => false),
  };
  wireEventWiring({
    events,
    evOn: createTeardownEventRegistrar(events, teardown),
    renderer,
    getProvider: () => 'provider',
    getModel: () => 'model',
    getSessionId: () => 'current',
    projectSlug: 'local',
    getActiveModeId: () => 'default',
    tuiOwnsScreen,
  });
  function close() {
    for (const off of teardown) off();
  }
  return { events, renderer, close };
}

it('renders sanitized MCP progress, logs and catalog changes only on diagnostics until teardown', () => {
  const { events, renderer, close } = setup();
  const name = 'local';
  events.emit('mcp.activity', { name, text: '#progress-3 2/5' });
  events.emit('mcp.activity', { name, text: 'info worker: \x1b[2Jready' });
  for (const kind of ['tools', 'resources', 'prompts', 'visibility'] as const) {
    events.emit('mcp.catalog.changed', { name, kind });
  }
  close();
  events.emit('mcp.activity', { name, text: 'late' });
  events.emit('mcp.server.disconnected', { name, reason: 'late', terminal: true });
  expect(renderer.writeInfo.mock.calls.flat()).toEqual([
    'MCP local: #progress-3 2/5',
    'MCP local: info worker: ready',
    'MCP local: tools changed',
    'MCP local: resources changed',
    'MCP local: prompts changed',
  ]);
  expect(renderer.writeWarning).not.toHaveBeenCalled();
  expect(renderer.write).not.toHaveBeenCalled();
});

it('warns once per terminal outage and reports only actual recoveries', () => {
  const { events, renderer, close } = setup();
  const name = 'flaky';
  const down = { name, reason: '\x1b[2Jreconnect-exhausted:5\nstack', terminal: true };
  for (const reason of ['idle-sleep', 'stop', 'exit:1']) {
    events.emit('mcp.server.disconnected', { name, reason });
  }
  events.emit('mcp.server.disconnected', down);
  events.emit('mcp.server.connected', { name: 'other', toolCount: 1 });
  events.emit('mcp.server.disconnected', down);
  expect(renderer.writeWarning.mock.calls.flat()).toEqual([
    'MCP server "flaky" is not connected (reconnect-exhausted:5); its tools are unavailable. Retry with /mcp restart flaky.',
  ]);
  events.emit('mcp.server.reconnected', { name, toolCount: 2 });
  events.emit('mcp.server.connected', { name, toolCount: 2 });
  expect(renderer.writeInfo.mock.calls.flat()).toEqual(['MCP server "flaky" is connected again.']);
  events.emit('mcp.server.disconnected', down);
  events.emit('mcp.server.connected', { name, toolCount: 0 });
  expect(renderer.writeWarning).toHaveBeenCalledTimes(2);
  expect(renderer.writeInfo).toHaveBeenCalledTimes(2);
  close();
});

it.each([true, false])('does not duplicate TUI or silent output (TUI: %s)', (tui) => {
  const { events, renderer, close } = setup(tui);
  renderer.isSilent.mockReturnValue(!tui);
  const name = 'local';
  events.emit('mcp.activity', { name, text: 'ready' });
  events.emit('mcp.catalog.changed', { name, kind: 'tools' });
  events.emit('mcp.server.disconnected', { name, reason: 'failed', terminal: true });
  renderer.isSilent.mockReturnValue(false);
  events.emit('mcp.server.connected', { name, toolCount: 1 });
  expect(renderer.writeInfo).not.toHaveBeenCalled();
  expect(renderer.writeWarning).not.toHaveBeenCalled();
  expect(renderer.write).not.toHaveBeenCalled();
  close();
});
