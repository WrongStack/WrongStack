import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServerDialog } from '../../src/components/SettingsPanel/MCPServerDialog';

const { handlers, client } = vi.hoisted(() => {
  const handlers = new Map<string, (message: unknown) => void>();
  const client = {
    on: vi.fn((type: string, handler: (message: unknown) => void) => {
      handlers.set(type, handler);
      return () => handlers.delete(type);
    }),
    send: vi.fn(),
    listMcpServers: vi.fn(),
    updateMcpServer: vi.fn(),
    addMcpServer: vi.fn(),
  };
  return { handlers, client };
});

vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => ({ client }),
}));

import { MCPSection } from '../../src/components/SettingsPanel/MCPSection';

function emitServerList(servers: unknown[]): void {
  act(() => {
    handlers.get('mcp.list')?.({ type: 'mcp.list', payload: { servers } });
  });
}

beforeEach(() => {
  handlers.clear();
  client.on.mockClear();
  client.send.mockClear();
  client.listMcpServers.mockClear();
  client.updateMcpServer.mockClear();
});

afterEach(() => {
  cleanup();
});

import { i18n } from '../../src/i18n';

describe('MCPSection Edit dialog', () => {
  // Pin the language before rendering: the component renders t()-derived
  // labels, and an unpinned translator can race initialization into raw keys.
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  it('loads stdio config details from the selected server', () => {
    render(<MCPSection />);
    emitServerList([
      {
        name: 'github',
        transport: 'stdio',
        status: 'stopped',
        enabled: false,
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: 'configured-token' },
      },
    ]);

    fireEvent.click(screen.getByTitle('Edit'));

    expect(screen.getByDisplayValue('npx')).toBeDefined();
    expect(screen.getByDisplayValue('-y @modelcontextprotocol/server-github')).toBeDefined();
    expect(screen.getByDisplayValue('GITHUB_TOKEN=configured-token')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(client.updateMcpServer).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'github',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-github'],
        env: { GITHUB_TOKEN: 'configured-token' },
      }),
    );
  });

  it('loads the configured URL for HTTP transports', () => {
    render(<MCPSection />);
    emitServerList([
      {
        name: 'remote',
        transport: 'streamable-http',
        status: 'stopped',
        enabled: false,
        url: 'https://mcp.example.com/mcp',
      },
    ]);

    fireEvent.click(screen.getByTitle('Edit'));

    expect(screen.getByDisplayValue('https://mcp.example.com/mcp')).toBeDefined();
  });
});

it('keeps spaces, JSON and Windows paths intact and ignores blank argument lines', () => {
  render(<MCPSection />);
  emitServerList([
    {
      name: 'local',
      transport: 'stdio',
      status: 'stopped',
      enabled: false,
      command: 'node',
      args: ['old'],
    },
  ]);
  fireEvent.click(screen.getByTitle('Edit'));
  const args = ['C:\\Example User\\server.js', '{"label":"a b"}'];
  fireEvent.change(screen.getByDisplayValue('old'), {
    target: { value: `${args.join('\n  \n')}\n` },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  expect(client.updateMcpServer).toHaveBeenCalledWith(expect.objectContaining({ args }));
});
it('renders activity and invalidates the displayed snapshot without a connection transition', async () => {
  render(<MCPSection />);
  emitServerList([{ name: 'local', transport: 'stdio', status: 'sleeping', enabled: true }]);
  act(() => {
    handlers.get('mcp.activity')?.({
      type: 'mcp.activity',
      payload: { name: 'local', text: 'indexing 4/5' },
    });
    handlers.get('mcp.server.discovered')?.({
      type: 'mcp.server.discovered',
      payload: { name: 'local', status: 'connected', tools: ['probe'] },
    });
    handlers.get('mcp.activity')?.({
      type: 'mcp.activity',
      payload: { name: 'local', text: 'info worker: ready' },
    });
    for (const kind of ['tools', 'resources', 'prompts', 'visibility']) {
      handlers.get('mcp.catalog.changed')?.({
        type: 'mcp.catalog.changed',
        payload: { name: 'local', kind },
      });
    }
  });
  expect(screen.getByText(/local: indexing 4\/5/).textContent).toBe(
    'local: info worker: ready\nlocal: indexing 4/5',
  );
  fireEvent.click(screen.getByText('local'));
  expect(screen.getByText(/^connected$/i)).toBeDefined();
  await vi.waitFor(() => expect(client.listMcpServers).toHaveBeenCalledTimes(2));
});

it('preserves preset restrictions and authentication when saving disabled recommendations', () => {
  const save = vi.fn();
  const config = {
    name: 'remote',
    transport: 'streamable-http',
    url: 'https://example.test/mcp',
    enabled: false,
    allowedTools: ['read'],
    bearerTokenEnv: 'REMOTE_TOKEN',
  };
  render(<ServerDialog open onOpenChange={vi.fn()} onSave={save} prefillConfig={config} />);
  fireEvent.click(screen.getByRole('button', { name: i18n.t('settings:mcp.addServer') }));
  expect(save).toHaveBeenCalledWith(expect.objectContaining(config));
});

it('sends cleared fields when editing, so a removed credential does not stay saved', () => {
  render(<MCPSection />);
  emitServerList([
    {
      name: 'github',
      transport: 'stdio',
      status: 'stopped',
      enabled: false,
      description: 'GitHub tools',
      command: 'npx',
      args: ['server'],
      env: { GITHUB_TOKEN: 'configured-token' },
    },
  ]);
  fireEvent.click(screen.getByTitle('Edit'));
  fireEvent.change(screen.getByDisplayValue('GITHUB_TOKEN=configured-token'), {
    target: { value: '' },
  });
  fireEvent.change(screen.getByDisplayValue('GitHub tools'), { target: { value: '' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
  // `mcp.update` keeps the stored value of every absent field.
  expect(client.updateMcpServer).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'github', command: 'npx', description: '', env: {} }),
  );
});
