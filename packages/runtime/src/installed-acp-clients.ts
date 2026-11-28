import { readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import type {
  AcpClientInventory,
  InstalledAcpClient,
} from '@wrongstack/contracts/types/acp-runtime';

const VSCODE_ACP_EXTENSION = /^formulahendry\.acp-client-\d/i;
const JETBRAINS_APP =
  /^(?:IntelliJ ?IDEA|Android ?Studio|PyCharm|WebStorm|GoLand|PhpStorm|CLion|Rider|RustRover|RubyMine|DataGrip|DataSpell|Aqua|idea|studio)(?:[ ._-]|$)/i;

async function names(dir: string): Promise<string[]> {
  return readdir(dir).catch(() => []);
}

async function isFile(file: string, executable = false): Promise<boolean> {
  const info = await stat(file).catch(() => undefined);
  return Boolean(
    info?.isFile() && (!executable || process.platform === 'win32' || info.mode & 0o111),
  );
}

async function isAcpExtension(file: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await readFile(file, 'utf8'));
    return pkg?.['publisher']?.toLowerCase() === 'formulahendry' && pkg?.['name'] === 'acp-client';
  } catch {
    return false;
  }
}

/** Only local installation markers are read. No editor is launched or configured. */
export async function detectInstalledAcpClients({
  home = homedir(),
  env = process.env,
}: {
  home?: string;
  env?: Readonly<Record<string, string | undefined>>;
} = {}): Promise<AcpClientInventory> {
  const windows = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const localDir = (dir: string) => isAbsolute(dir) && !(windows && /^[\\/]{2}/.test(dir));
  const pathDirs = (env['PATH'] ?? env['Path'] ?? '')
    .split(delimiter)
    .map((dir) => dir.replace(/^"|"$/g, ''))
    .filter(localDir);
  const userPrograms =
    env['LOCALAPPDATA'] && localDir(env['LOCALAPPDATA'])
      ? join(env['LOCALAPPDATA'], 'Programs')
      : undefined;
  const programDirs = [userPrograms, env['ProgramFiles'], env['ProgramFiles(x86)']].filter(
    (dir): dir is string => !!dir && localDir(dir),
  );
  const applications = mac ? ['/Applications', join(home, 'Applications')] : [];
  const exe = (name: string) => (windows ? name + '.exe' : name);
  const onPath = (name: string, allowShim = false) =>
    pathDirs.flatMap((dir) => [
      join(dir, exe(name)),
      ...(windows && allowShim ? [join(dir, name + '.cmd')] : []),
    ]);
  const has = async (files: readonly string[]) =>
    (await Promise.all(files.map((file) => isFile(file, true)))).some(Boolean);

  const cli = [
    join(home, '.wrongstack', 'bin', exe('wstack')),
    ...onPath('wstack'),
    ...onPath('wrongstack'),
  ];
  const zed = [
    ...onPath('zed'),
    ...programDirs.flatMap((dir) =>
      ['Zed', 'Zed Preview'].map((name) => join(dir, name, 'zed.exe')),
    ),
    ...applications.flatMap((dir) =>
      ['Zed', 'Zed Preview'].map((name) => join(dir, name + '.app', 'Contents', 'MacOS', 'zed')),
    ),
    ...(windows || mac ? [] : [join(home, '.local', 'zed.app', 'bin', 'zed')]),
  ];
  const code = async (insiders: boolean) => {
    const suffix = insiders ? ' Insiders' : '';
    const formula = insiders ? 'code-insiders' : 'code';
    const installed = await has([
      ...onPath(formula, true),
      ...programDirs.map((dir) =>
        join(dir, 'Microsoft VS Code' + suffix, insiders ? 'Code - Insiders.exe' : 'Code.exe'),
      ),
      ...applications.map((dir) =>
        join(
          dir,
          'Visual Studio Code' + (insiders ? ' - Insiders' : '') + '.app',
          'Contents',
          'Resources',
          'app',
          'bin',
          'code',
        ),
      ),
    ]);
    if (!installed) return null;
    const extensions = join(home, insiders ? '.vscode-insiders' : '.vscode', 'extensions');
    const packages = (await names(extensions)).filter((name) => VSCODE_ACP_EXTENSION.test(name));
    const available = (
      await Promise.all(
        packages.map((name) => isAcpExtension(join(extensions, name, 'package.json'))),
      )
    ).some(Boolean);
    return available;
  };
  const jetBrains = async () => {
    if (
      await has(
        [
          'idea',
          'pycharm',
          'webstorm',
          'goland',
          'clion',
          'rider',
          'phpstorm',
          'rustrover',
          'datagrip',
        ].flatMap((name) => [...onPath(name, true), ...(windows ? onPath(name + '64') : [])]),
      )
    )
      return true;
    const toolbox =
      windows && env['LOCALAPPDATA']
        ? join(env['LOCALAPPDATA'], 'JetBrains', 'Toolbox', 'apps')
        : mac
          ? join(home, 'Library', 'Application Support', 'JetBrains', 'Toolbox', 'apps')
          : join(
              env['XDG_DATA_HOME'] || join(home, '.local', 'share'),
              'JetBrains',
              'Toolbox',
              'apps',
            );
    const roots = [
      ...programDirs.map((dir) => join(dir, 'JetBrains')),
      ...applications,
      toolbox,
      ...(windows || mac ? [] : ['/opt']),
    ];
    const installs = await Promise.all(
      roots
        .filter(localDir)
        .map(async (root) =>
          (await names(root))
            .filter((name) => JETBRAINS_APP.test(name))
            .map((name) => join(root, name)),
        ),
    );
    return (
      await Promise.all(
        installs
          .flat()
          .map(async (dir) =>
            (
              await Promise.all([
                isFile(join(dir, 'product-info.json')),
                isFile(join(dir, 'Contents', 'Resources', 'product-info.json')),
              ])
            ).some(Boolean),
          ),
      )
    ).some(Boolean);
  };
  const [cliMatches, hasZed, stable, insiders, hasJetBrains, acpx, orca] = await Promise.all([
    Promise.all(cli.map((file) => isFile(file, true))),
    has(zed),
    code(false),
    code(true),
    jetBrains(),
    has([
      ...onPath('acpx', true),
      join(home, '.bun', 'bin', exe('acpx')),
      ...(windows && env['APPDATA'] && localDir(env['APPDATA'])
        ? [join(env['APPDATA'], 'npm', 'acpx.cmd')]
        : []),
    ]),
    has([
      ...onPath('orca', true),
      ...programDirs.map((dir) => join(dir, 'orca', 'Orca.exe')),
      ...applications.map((dir) => join(dir, 'Orca.app', 'Contents', 'MacOS', 'Orca')),
    ]),
  ]);
  const command = cli[cliMatches.indexOf(true)] ?? null;
  const launch = { command: command ?? 'wstack', args: ['acp'] };
  const format = (config: object) => JSON.stringify(config, null, 2);
  const clients: InstalledAcpClient[] = [];
  if (hasZed)
    clients.push({
      id: 'zed',
      name: 'Zed',
      status: 'custom-agent',
      setup: 'zed',
      guide: 'https://zed.dev/docs/ai/external-agents',
      config: format({ agent_servers: { WrongStack: { type: 'custom', ...launch } } }),
    });
  if (hasJetBrains)
    clients.push({
      id: 'jetbrains',
      name: 'JetBrains IDE',
      status: 'ai-assistant',
      setup: 'jetbrains',
      guide: 'https://www.jetbrains.com/help/ai-assistant/acp.html',
      config: format({ agent_servers: { WrongStack: launch } }),
    });
  for (const [id, name, available] of [
    ['vscode', 'Visual Studio Code', stable],
    ['vscode-insiders', 'Visual Studio Code Insiders', insiders],
  ] as const) {
    if (available === null) continue;
    clients.push({
      id,
      name,
      status: available ? 'custom-agent' : 'extension-needed',
      setup: 'vscode',
      guide: available
        ? 'https://github.com/formulahendry/vscode-acp#quick-start'
        : 'https://marketplace.visualstudio.com/items?itemName=formulahendry.acp-client',
      config: format({ 'acp.agents': { WrongStack: launch } }),
    });
  }
  if (acpx)
    clients.push({
      id: 'acpx',
      name: 'acpx',
      status: 'custom-agent',
      setup: 'acpx',
      guide: 'https://github.com/openclaw/acpx/blob/main/docs/custom-agents.md',
      config: format({ agents: { wrongstack: { argv: [launch.command, 'acp'] } } }),
    });
  if (orca)
    clients.push({
      id: 'orca',
      name: 'Orca',
      status: 'terminal',
      setup: 'orca',
      guide: 'https://github.com/stablyai/orca/issues/36718',
      config: 'wstack',
    });
  return { command, clients };
}
