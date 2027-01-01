import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { buildChildEnv, buildWin32CmdShimInvocation } from '@wrongstack/core/utils';
import { detectTypeScriptFlavor } from '../typescript-flavor.js';
import { commandExistsOnPath, resolveServerCommand } from '../utils/command-resolver.js';

export interface LanguageServerConfig {
  binary: string;
  npmPackages?: string[];
  args?: string[];
  languages: string[];
  rootPatterns?: string[];
  toolchain?: {
    command: string;
    args: string[];
    label: string;
  };
}

export interface InstallResult {
  language: string;
  binary: string;
  alreadyInstalled: boolean;
  dryRun: boolean;
  installCommand?: string;
  packageManager?: string;
  error?: string;
}

export const LANGUAGE_SERVERS: Record<string, LanguageServerConfig> = {
  typescript: {
    binary: 'typescript-language-server',
    npmPackages: ['typescript', 'typescript-language-server'],
    args: ['--stdio'],
    languages: ['typescript', 'typescriptreact', 'javascript', 'javascriptreact'],
    rootPatterns: ['tsconfig.json', 'jsconfig.json', 'package.json'],
  },
  python: {
    binary: 'pyright-langserver',
    npmPackages: ['pyright'],
    args: ['--stdio'],
    languages: ['python'],
    rootPatterns: ['pyproject.toml', 'pyrightconfig.json', 'setup.py', 'requirements.txt'],
  },
  json: {
    binary: 'vscode-json-language-server',
    npmPackages: ['vscode-langservers-extracted'],
    args: ['--stdio'],
    languages: ['json'],
    rootPatterns: ['package.json'],
  },
  html: {
    binary: 'vscode-html-language-server',
    npmPackages: ['vscode-langservers-extracted'],
    args: ['--stdio'],
    languages: ['html'],
    rootPatterns: ['package.json'],
  },
  css: {
    binary: 'vscode-css-language-server',
    npmPackages: ['vscode-langservers-extracted'],
    args: ['--stdio'],
    languages: ['css', 'scss'],
    rootPatterns: ['package.json'],
  },
  yaml: {
    binary: 'yaml-language-server',
    npmPackages: ['yaml-language-server'],
    args: ['--stdio'],
    languages: ['yaml'],
    rootPatterns: ['package.json', '.git'],
  },
  shell: {
    binary: 'bash-language-server',
    npmPackages: ['bash-language-server'],
    args: ['start'],
    languages: ['shellscript'],
    rootPatterns: ['package.json', '.git'],
  },
  go: {
    binary: 'gopls',
    toolchain: {
      command: 'go',
      args: ['install', 'golang.org/x/tools/gopls@latest'],
      label: 'Go toolchain',
    },
    languages: ['go'],
    rootPatterns: ['go.mod', 'go.work'],
  },
  rust: {
    binary: 'rust-analyzer',
    toolchain: {
      command: 'rustup',
      args: ['component', 'add', 'rust-analyzer'],
      label: 'Rust toolchain',
    },
    languages: ['rust'],
    rootPatterns: ['Cargo.toml'],
  },
  ruby: {
    binary: 'ruby-lsp',
    toolchain: {
      command: 'gem',
      args: ['install', 'ruby-lsp'],
      label: 'RubyGems',
    },
    languages: ['ruby'],
    rootPatterns: ['Gemfile', '.ruby-version'],
  },
  csharp: {
    binary: 'csharp-ls',
    toolchain: {
      command: 'dotnet',
      args: ['tool', 'install', '--global', 'csharp-ls'],
      label: '.NET toolchain',
    },
    languages: ['csharp'],
    rootPatterns: ['*.sln', '*.csproj', 'global.json', '.git'],
  },
  php: {
    binary: 'intelephense',
    npmPackages: ['intelephense'],
    args: ['--stdio'],
    languages: ['php'],
    rootPatterns: ['composer.json', '.git'],
  },
};

export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGE_SERVERS);

/**
 * Resolve version-sensitive install presets against the current workspace.
 * TypeScript 7 is itself an LSP server and cannot be driven by
 * typescript-language-server because it no longer ships tsserver.js.
 */
export async function languageServerForWorkspace(
  language: string,
  cwd: string,
): Promise<LanguageServerConfig | undefined> {
  const server = Object.hasOwn(LANGUAGE_SERVERS, language) ? LANGUAGE_SERVERS[language] : undefined;
  if (!server || language !== 'typescript') return server;
  if ((await detectTypeScriptFlavor(cwd)) !== 'native') return server;

  return {
    ...server,
    binary: 'tsc',
    npmPackages: ['typescript'],
    args: ['--lsp', '--stdio'],
  };
}

/**
 * Install a language server for the given language.
 * Returns an InstallResult describing what happened.
 */
export async function installLang(
  language: string,
  server: LanguageServerConfig,
  cwd: string,
  dryRun = false,
): Promise<InstallResult> {
  // Check if already available on PATH or in node_modules/.bin
  // User-initiated install: adopting a project-local binary is the point
  // (WS-SEC-01 restricts this to user-present paths only).
  const existing = await resolveServerCommand(server.binary, cwd, { allowProjectLocal: true });
  if (existing) {
    return { language, binary: server.binary, alreadyInstalled: true, dryRun: false };
  }

  // Toolchain-based install (Go, Rust, Ruby)
  if (server.toolchain) {
    const { command, args, label } = server.toolchain;

    if (!(await commandExistsOnPath(command))) {
      return {
        language,
        binary: server.binary,
        alreadyInstalled: false,
        dryRun,
        installCommand: `${command} ${args.join(' ')}`,
        error: `${label} (${command}) is not on your PATH. Install it first.`,
      };
    }

    const installCmd = `${command} ${args.join(' ')}`;

    if (dryRun) {
      return {
        language,
        binary: server.binary,
        alreadyInstalled: false,
        dryRun: true,
        installCommand: installCmd,
      };
    }

    await runCommand(command, args, cwd, label);
    return {
      language,
      binary: server.binary,
      alreadyInstalled: false,
      dryRun: false,
      packageManager: 'system',
      installCommand: installCmd,
    };
  }

  // npm-based install
  if (server.npmPackages && server.npmPackages.length > 0) {
    const { command, args } = npmInstallCommand(server.npmPackages, cwd);
    const installCmd = `${command} ${args.join(' ')}`;

    if (dryRun) {
      return {
        language,
        binary: server.binary,
        alreadyInstalled: false,
        dryRun: true,
        installCommand: installCmd,
      };
    }

    try {
      await runCommand(command, args, cwd, `Installing ${language} LSP server via npm`);
      return {
        language,
        binary: server.binary,
        alreadyInstalled: false,
        dryRun: false,
        installCommand: installCmd,
      };
    } catch (err) {
      return {
        language,
        binary: server.binary,
        alreadyInstalled: false,
        dryRun: false,
        installCommand: installCmd,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    language,
    binary: server.binary,
    alreadyInstalled: false,
    dryRun,
    error: 'No installation method available for this server.',
  };
}

type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun';

function npmInstallCommand(packages: string[], cwd: string): { command: string; args: string[] } {
  // Detect PM from lock files but fall back to pnpm as the default
  const pm = detectPackageManagerSync(cwd);
  if (pm === 'pnpm') return { command: 'pnpm', args: ['add', '-D', ...packages] };
  if (pm === 'yarn') return { command: 'yarn', args: ['add', '-D', ...packages] };
  if (pm === 'bun') return { command: 'bun', args: ['add', '-d', ...packages] };
  return { command: 'npm', args: ['install', '-D', ...packages] };
}

function detectPackageManagerSync(cwd: string): PackageManager {
  // Heuristic only — async version checks actual files
  if (existsSync(path.join(cwd, 'pnpm-lock.yaml'))) return 'pnpm';
  if (existsSync(path.join(cwd, 'bun.lockb')) || existsSync(path.join(cwd, 'bun.lock')))
    return 'bun';
  if (existsSync(path.join(cwd, 'yarn.lock'))) return 'yarn';
  return 'npm';
}

function runCommand(command: string, args: string[], cwd: string, label: string): Promise<void> {
  return new Promise((resolve, reject) => {
    // See `setup.ts#runCommand`: `shell: true` for a `.cmd` shim is the
    // BatBadBut / CVE-2024-27980 shape. Route through the repo's single safe
    // construction instead of hand-rolling the flag.
    const invocation = resolveInstallCommandInvocation(command, args);
    const child = spawn(invocation.command, invocation.args, {
      cwd,
      env: buildChildEnv(),
      stdio: 'inherit',
      windowsHide: true,
      windowsVerbatimArguments: invocation.windowsVerbatimArguments,
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${label}: ${command} exited with code ${code ?? 'null'}`));
    });
  });
}

function resolveInstallCommandInvocation(
  command: string,
  args: string[],
  platform: NodeJS.Platform = process.platform,
) {
  const isWindowsBatch = platform === 'win32' && /\.(cmd|bat)$/i.test(command);
  return isWindowsBatch
    ? buildWin32CmdShimInvocation(command, args)
    : { command, args, windowsVerbatimArguments: false };
}

/** Direct-module test seam; not re-exported by the package barrel. */
export const installCoverage = { resolveInstallCommandInvocation };
