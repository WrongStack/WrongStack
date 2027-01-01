/** Maximum retained stdout or stderr for a spawned verification process. */
export const MAX_PROCESS_OUTPUT_BYTES = 4 * 1024 * 1024;

/** Collect child-process output without allowing a chatty process to exhaust RAM. */
export class BoundedProcessOutput {
  private readonly chunks: Buffer[] = [];
  private bytes = 0;
  private truncated = false;

  private readonly maxBytes: number;

  constructor(maxBytes = MAX_PROCESS_OUTPUT_BYTES) {
    this.maxBytes = Number.isFinite(maxBytes)
      ? Math.max(0, Math.floor(maxBytes))
      : MAX_PROCESS_OUTPUT_BYTES;
  }

  append(chunk: Buffer | string): void {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    const remaining = this.maxBytes - this.bytes;
    if (remaining > 0) {
      if (buffer.byteLength <= remaining) {
        this.chunks.push(buffer);
        this.bytes += buffer.byteLength;
      } else {
        this.chunks.push(Buffer.from(buffer.subarray(0, remaining)));
        this.bytes += remaining;
      }
    }
    if (buffer.byteLength > remaining) this.truncated = true;
  }

  get retainedBytes(): number {
    return this.bytes;
  }

  toString(): string {
    const output = Buffer.concat(this.chunks, this.bytes).toString('utf8');
    return this.truncated
      ? `${output}\n--- output truncated after ${this.maxBytes} bytes ---`
      : output;
  }
}

// ─── Command Allowlist ──────────────────────────────────────────────────────

/**
 * Regex that detects shell metacharacters used to chain multiple commands.
 *
 * Blocked operators:
 *   `&&`, `||` — command chaining
 *   `;`, `|`, `` ` `` — separator, pipe, command substitution
 *   `>`, `<`, `&` — redirections and backgrounding
 *   `$(` — command substitution
 *   `\n`, `\r` — newline / carriage return as command separators
 */
export const SHELL_OPERATOR_RE = /(?:&&|\|\||[;&<>|`\n\r]|\$[({])/;
export const ENV_EXPANSION_RE = /(?:\$[A-Za-z_]|%[^%\r\n]+%|![^!\r\n]+!)/;

/**
 * Commands permitted by default — read-only inspection only.
 */
export const DEFAULT_ALLOWED_COMMANDS: readonly string[] = ['pwd', 'true', 'false', 'test'];

/** Commands explicitly blocked even when they would otherwise pass the allowlist. */
export const DEFAULT_BLOCKED_COMMANDS: readonly string[] = [
  'rm',
  'del',
  'erase',
  'rmdir',
  'rd',
  'rmtree',
  'mk',
  'mkdir',
  'md',
  'mv',
  'move',
  'cp',
  'copy',
  'xcopy',
  'robocopy',
  'ren',
  'rename',
  'ln',
  'link',
  'mklink',
  'install',
  'touch',
  'kill',
  'taskkill',
  'pkill',
  'shutdown',
  'reboot',
  'halt',
  'poweroff',
  'init',
  'chmod',
  'chown',
  'chgrp',
  'attrib',
  'cacls',
  'icacls',
  'format',
  'fdisk',
  'dd',
  'mkfs',
  'mount',
  'umount',
  'diskpart',
  'wget',
  'curl',
  'fetch',
  'nc',
  'netcat',
  'telnet',
  'ssh',
  'scp',
  'rsync',
  'ftp',
  'sftp',
  'sudo',
  'su',
  'runas',
  'doas',
  'sh',
  'bash',
  'zsh',
  'ksh',
  'dash',
  'ash',
  'cmd',
  'powershell',
  'pwsh',
  'apt',
  'apt-get',
  'dpkg',
  'rpm',
  'yum',
  'dnf',
  'pacman',
  'zypper',
  'brew',
  'port',
  'choco',
  'scoop',
  'winget',
  'npm',
  'npx',
  'pnpm',
  'yarn',
  'bun',
  'deno',
  'node',
  'make',
  'cmake',
  'gcc',
  'g++',
  'clang',
  'rustc',
  'tar',
  'gzip',
  'gunzip',
  'zip',
  'unzip',
  '7z',
  'rar',
  'base64',
  'base32',
  'openssl',
  'gpg',
  'reg',
  'regedit',
  'sc',
  'net',
  'netsh',
  'vssadmin',
  'bcdedit',
  'invoke-webrequest',
  'iwr',
  'perl',
  'python',
  'python3',
  'ruby',
  'php',
  'lua',
  'tclsh',
  'find',
];

export interface CommandAllowlistConfig {
  allowedCommands?: readonly string[] | undefined;
  blockedCommands?: readonly string[] | undefined;
  allowAll?: boolean | undefined;
}

/**
 * A parsed `pnpm exec` command that the verifier runs by resolving the local
 * executable directly. The verifier never spawns pnpm itself.
 */
export interface ConstrainedPnpmExecCommand {
  executable: 'tsc' | 'vitest';
  args: string[];
}

export function normalizeBaseCommand(token: string): string {
  return token
    .replace(/^.*[/\\]/, '')
    .toLowerCase()
    .replace(/\.(?:exe|cmd|bat|com)$/i, '');
}

export function buildAllowlist(config: CommandAllowlistConfig | undefined): {
  allow: Set<string>;
  block: Set<string>;
} {
  const allow = new Set(DEFAULT_ALLOWED_COMMANDS.map((c) => normalizeBaseCommand(c)));
  const block = new Set(DEFAULT_BLOCKED_COMMANDS.map((c) => normalizeBaseCommand(c)));
  if (config?.allowedCommands) {
    for (const cmd of config.allowedCommands) {
      if (cmd.startsWith('+')) {
        allow.add(normalizeBaseCommand(cmd.slice(1)));
      } else if (cmd.startsWith('-')) {
        allow.delete(normalizeBaseCommand(cmd.slice(1)));
      } else {
        allow.add(normalizeBaseCommand(cmd));
      }
    }
  }
  if (config?.blockedCommands) {
    for (const cmd of config.blockedCommands) {
      if (cmd.startsWith('+')) {
        block.delete(normalizeBaseCommand(cmd.slice(1)));
      } else {
        block.add(normalizeBaseCommand(cmd));
      }
    }
  }
  return { allow, block };
}

/** Environment variable that widens the verifier's command allowlist. */
export const VERIFIER_COMMANDS_ENV = 'WRONGSTACK_KANBAN_VERIFIER_COMMANDS';

/**
 * Parse the verifier command-allowlist env var: comma-separated base
 * commands using buildAllowlist syntax (`+tsc` adds, `-tsc` removes).
 * Returns undefined when unset or empty so the defaults stay untouched.
 * Deliberately never grants `allowAll` — an inherited environment variable
 * must not be able to disable the verifier's command gate entirely, and the
 * hard blocklist (pnpm, node, shells, …) always keeps precedence.
 */
export function commandAllowlistFromEnv(
  env: NodeJS.ProcessEnv | Record<string, string | undefined>,
): CommandAllowlistConfig | undefined {
  const raw = env[VERIFIER_COMMANDS_ENV];
  if (raw === undefined || raw.trim() === '') return undefined;
  const allowedCommands = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  return allowedCommands.length === 0 ? undefined : { allowedCommands };
}

/** Parse a command string into an executable and argv without invoking a shell. */
export function parseCommandArguments(command: string): string[] | string {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let tokenStarted = false;

  for (const char of command) {
    if (quote) {
      if (char === quote) quote = null;
      else current += char;
      tokenStarted = true;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      tokenStarted = true;
    } else if (/\s/.test(char)) {
      if (tokenStarted) {
        args.push(current);
        current = '';
        tokenStarted = false;
      }
    } else {
      current += char;
      tokenStarted = true;
    }
  }

  if (quote) return 'Command contains an unterminated quoted argument.';
  if (tokenStarted) args.push(current);
  return args;
}

/** Extract the base executable name from a command string. */
export function extractBaseCommand(command: string): string {
  const parsed = parseCommandArguments(command);
  return typeof parsed === 'string' ? '' : normalizeBaseCommand(parsed[0] ?? '');
}

function isProjectRelativePath(value: string): boolean {
  const normalized = value.replaceAll('\\', '/');
  return (
    normalized.length > 0 &&
    !normalized.startsWith('-') &&
    !normalized.startsWith('/') &&
    !/^[A-Za-z]:/.test(normalized) &&
    !normalized.split('/').includes('..') &&
    !SHELL_OPERATOR_RE.test(normalized) &&
    !ENV_EXPANSION_RE.test(normalized)
  );
}

/**
 * Recognize the two package-manager-looking forms that the verifier can run
 * safely by bypassing pnpm and resolving a local binary itself. Every other
 * pnpm subcommand remains blocked by the generic package-manager gate.
 */
export function parseConstrainedPnpmExec(
  tokens: readonly string[],
): ConstrainedPnpmExecCommand | string | null {
  if (normalizeBaseCommand(tokens[0] ?? '') !== 'pnpm') return null;
  const rawSubcommand = tokens[1] ?? '';
  if (normalizeBaseCommand(rawSubcommand) !== 'exec' || /[/\\]/.test(rawSubcommand)) {
    return 'Command "pnpm" is blocked by the verifier security policy; only constrained "pnpm exec" verification commands are supported.';
  }

  const rawExecutable = tokens[2] ?? '';
  const executable = normalizeBaseCommand(rawExecutable);
  if (
    rawExecutable.trim() !== rawExecutable ||
    /[/\\]/.test(rawExecutable) ||
    /\.(?:exe|cmd|bat|com)$/i.test(rawExecutable) ||
    (executable !== 'tsc' && executable !== 'vitest')
  ) {
    return 'Constrained "pnpm exec" supports only the local "tsc" and "vitest" executables.';
  }

  const args = [...tokens.slice(3)];
  if (executable === 'tsc') {
    if (
      args.length !== 3 ||
      args[0] !== '--noEmit' ||
      args[1] !== '--project' ||
      !isProjectRelativePath(args[2] ?? '')
    ) {
      return 'Constrained "pnpm exec tsc" requires exactly "--noEmit --project <project-relative-tsconfig>".';
    }
    return { executable, args };
  }

  if (args[0] !== 'run') {
    return 'Constrained "pnpm exec vitest" requires the "run" subcommand.';
  }
  let firstTestPath = 1;
  if (args[1] === '--root') {
    if (args[2] !== '.') return 'Constrained "pnpm exec vitest" permits only "--root .".';
    firstTestPath = 3;
  }
  const testPaths = args.slice(firstTestPath);
  if (
    testPaths.length === 0 ||
    testPaths.some(
      (testPath) => !isProjectRelativePath(testPath) || !/\.test\.[cm]?[jt]sx?$/i.test(testPath),
    )
  ) {
    return 'Constrained "pnpm exec vitest" requires one or more project-relative *.test.* paths.';
  }
  return { executable, args };
}

/** Validate a command string. Returns null if allowed, or an error message. */
export function validateCommand(
  command: string,
  config: {
    allow: Set<string>;
    block: Set<string>;
    allowAll: boolean;
  },
): string | null {
  const tokens = parseCommandArguments(command);
  if (typeof tokens === 'string') return tokens;
  const base = normalizeBaseCommand(tokens[0] ?? '');
  if (!base) return 'Empty command.';
  if (command.includes('\n') || command.includes('\r')) {
    return 'Command contains newline or carriage return characters which are not permitted.';
  }
  // The operator gate is UNCONDITIONAL. It used to be skippable via an
  // `allowShellOperators` config flag that no production caller ever set — only
  // tests did. That flag was one caller away from command injection: an
  // allowlisted base command resolving to a Windows `node_modules/.bin/*.cmd`
  // shim spawns with `shell: true` and DEP0190 argument concatenation
  // (verification-context.ts `resolveConfiguredExecutable`), so an unfiltered
  // `&&` or `|` in the command string would have reached cmd.exe verbatim. An
  // escape hatch whose only safety property is "nobody calls it yet" is not a
  // control; the hatch is gone instead.
  const testTarget = process.platform === 'win32' ? command.replaceAll('^', '') : command;
  if (SHELL_OPERATOR_RE.test(testTarget)) {
    return 'Command contains shell operators (&&, ||, ;, |, &, >, <, backticks, $()) which are not permitted in the verifier.';
  }
  if (ENV_EXPANSION_RE.test(testTarget)) {
    return 'Command contains environment-variable expansion, which is not permitted in the verifier.';
  }
  const constrainedPnpmExec = parseConstrainedPnpmExec(tokens);
  if (constrainedPnpmExec !== null) {
    return typeof constrainedPnpmExec === 'string' ? constrainedPnpmExec : null;
  }
  if (config.block.has(base)) {
    return `Command "${base}" is blocked by the verifier security policy.`;
  }
  // The allowlist names a command and is matched on the basename, but the
  // configured-command branch spawns the RAW token: `/elsewhere/tsc` passed as
  // `tsc` and ran a different binary. Same rule as constrained `pnpm exec`.
  if (!config.allowAll && /[/\\]/.test(tokens[0] ?? '')) {
    return `Command "${base}" must be a bare executable name; path-qualified executables are not permitted in the verifier.`;
  }
  if (!config.allowAll && !config.allow.has(base)) {
    return `Command "${base}" is not in the verifier allowlist.`;
  }
  return null;
}
