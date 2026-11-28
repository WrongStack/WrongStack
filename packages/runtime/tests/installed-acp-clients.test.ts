import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { detectInstalledAcpClients } from '../src/installed-acp-clients.js';

it('uses install markers, checks VS Code channels independently and builds custom agent configs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'wrongstack-acp-clients-'));
  const bin = join(root, 'bin');
  const appData = join(root, 'app-data');
  const programFiles = join(root, 'programs');
  const exe = (name: string) => (process.platform === 'win32' ? name + '.exe' : name);
  const create = async (file: string, data = '{}') => {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data, { mode: 0o755 });
  };
  try {
    const command = join(root, '.wrongstack', 'bin', exe('wstack'));
    await Promise.all([
      create(command),
      create(join(bin, exe('zed'))),
      create(join(bin, exe('code'))),
      create(join(bin, exe('code-insiders'))),
      create(join(bin, exe('acpx'))),
      create(join(bin, exe('orca'))),
      create(join(programFiles, 'JetBrains', 'WebStorm', 'product-info.json')),
      create(
        join(root, '.vscode', 'extensions', 'formulahendry.acp-client-1.0', 'package.json'),
        '{"publisher":"formulahendry","name":"acp-client"}',
      ),
      create(join(root, '.vscode-insiders', 'extensions', 'other.acp-client-1.0', 'package.json')),
    ]);
    // An empty extension directory left by an uninstall is insufficient.
    await mkdir(join(root, '.vscode-insiders', 'extensions', 'formulahendry.acp-client-1.0'));
    const inventory = await detectInstalledAcpClients({
      home: root,
      env: { PATH: `"${bin}"`, LOCALAPPDATA: appData, ProgramFiles: programFiles },
    });
    expect(inventory.command).toBe(command);
    const byId = Object.fromEntries(inventory.clients.map((client) => [client.id, client]));
    expect(byId['vscode']).toMatchObject({ status: 'custom-agent' });
    expect(byId['vscode-insiders']).toMatchObject({ status: 'extension-needed' });
    expect(byId['jetbrains']).toMatchObject({ status: 'ai-assistant' });
    expect(byId['orca']).toMatchObject({ status: 'terminal', config: 'wstack' });
    expect(JSON.parse(byId['zed']!.config!)).toEqual({
      agent_servers: { WrongStack: { type: 'custom', command, args: ['acp'] } },
    });
    expect(JSON.parse(byId['acpx']!.config!)).toEqual({
      agents: { wrongstack: { argv: [command, 'acp'] } },
    });
    expect(JSON.parse(byId['vscode']!.config!)).toEqual({
      'acp.agents': { WrongStack: { command, args: ['acp'] } },
    });
    const withoutCli = await detectInstalledAcpClients({ home: appData, env: { PATH: bin } });
    expect(withoutCli.command).toBeNull();
    expect(withoutCli.clients.find((client) => client.id === 'zed')?.config).toContain(
      '"command": "wstack"',
    );
    expect(withoutCli.clients.find((client) => client.id === 'vscode')?.status).toBe(
      'extension-needed',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
