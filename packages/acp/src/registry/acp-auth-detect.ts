/**
 * Local authentication / login detection for ACP coding agents.
 *
 * Security contract:
 *   - NEVER returns, logs, or stores credential contents or token values.
 *   - Only checks whether a non-empty credential file / env var / auth marker
 *     exists on disk, and returns `{ status, source }` where `source` is a
 *     generic label like `'local credentials'` or `'ANTHROPIC_API_KEY'`.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { canonicalAcpAgentId } from './agent-ids.js';
import type { AcpAuthStatus } from './contracts.js';

export interface AcpAuthCheckResult {
  readonly status: AcpAuthStatus;
  /** Generic, non-secret description of the detected auth source. */
  readonly source?: string;
}

export interface AcpAuthDetectOptions {
  readonly home?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

interface AuthRule {
  /** Environment variables whose non-empty value indicates authentication. */
  readonly envVars?: readonly string[];
  /** Relative paths under `home` whose non-empty file presence indicates auth. */
  readonly homeFiles?: readonly string[];
  /** Relative directories under `home` containing at least one `.json` / credential file. */
  readonly homeCredentialDirs?: readonly string[];
  /** Optional custom predicate for platform-specific or structured checks. */
  readonly check?: (ctx: {
    home: string;
    env: NodeJS.ProcessEnv;
    platform: NodeJS.Platform;
  }) => string | null;
}

function isNonEmptyFile(filePath: string): boolean {
  try {
    const info = statSync(filePath);
    return info.isFile() && info.size > 2;
  } catch {
    return false;
  }
}

function hasCredentialFileInDir(dirPath: string): boolean {
  try {
    const entries = readdirSync(dirPath);
    for (const name of entries) {
      if (name.endsWith('.lock') || name.endsWith('.tmp')) continue;
      if (name.endsWith('.json') || name.endsWith('.keyring') || name.endsWith('.token')) {
        if (isNonEmptyFile(join(dirPath, name))) return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

function jsonHasTruthyKey(filePath: string, keys: readonly string[]): boolean {
  try {
    const raw = readFileSync(filePath, 'utf8');
    if (!raw.trim()) return false;
    const parsed = JSON.parse(raw) as Record<string, unknown> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    return keys.some((key) => {
      const value = parsed[key];
      if (typeof value === 'string') return value.trim().length > 0;
      if (Array.isArray(value)) return value.length > 0;
      if (value && typeof value === 'object') return Object.keys(value).length > 0;
      return Boolean(value);
    });
  } catch {
    return false;
  }
}

function jsonHasAnyEntry(filePath: string): boolean {
  try {
    const raw = readFileSync(filePath, 'utf8');
    if (!raw.trim()) return false;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return false;
    if (Array.isArray(parsed)) return parsed.length > 0;
    return Object.keys(parsed).length > 0;
  } catch {
    return false;
  }
}

const AUTH_RULES: Readonly<Record<string, AuthRule>> = {
  'claude-code': {
    envVars: ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN'],
    homeFiles: ['.claude/.credentials.json'],
    check: ({ home }) =>
      jsonHasTruthyKey(join(home, '.claude.json'), ['oauthAccount', 'primaryApiKey'])
        ? 'local account'
        : null,
  },
  'codex-cli': {
    envVars: ['OPENAI_API_KEY', 'CODEX_API_KEY'],
    homeFiles: ['.codex/auth.json'],
  },
  opencode: {
    envVars: ['OPENCODE_API_KEY', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
    homeFiles: ['.local/share/opencode/auth.json', '.config/opencode/auth.json'],
    check: ({ home }) => {
      const authFile = join(home, '.local', 'share', 'opencode', 'auth.json');
      return jsonHasAnyEntry(authFile) ? 'local credentials' : null;
    },
  },
  'antigravity-acp': {
    homeCredentialDirs: ['.antigravitycli'],
    check: ({ home }) => {
      if (jsonHasTruthyKey(join(home, '.gemini', 'google_accounts.json'), ['active', 'old'])) {
        return 'Google account';
      }
      if (isNonEmptyFile(join(home, '.gemini', 'oauth_creds.json'))) {
        return 'local OAuth';
      }
      return null;
    },
  },
  'gemini-cli': {
    envVars: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
    homeFiles: ['.gemini/oauth_creds.json'],
    check: ({ home }) =>
      jsonHasTruthyKey(join(home, '.gemini', 'google_accounts.json'), ['active'])
        ? 'Google account'
        : null,
  },
  'pi-acp': {
    envVars: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY'],
    homeFiles: ['.pi/auth.json', '.pi/agent/auth.json'],
  },
  'command-code': {
    envVars: ['COMMAND_CODE_API_KEY'],
    homeFiles: ['.commandcode/auth.json'],
  },
  'factory-droid': {
    envVars: ['FACTORY_API_KEY'],
    homeFiles: ['.factory/auth.v2.keyring', '.factory/auth.json'],
  },
  kimi: {
    envVars: ['KIMI_API_KEY', 'MOONSHOT_API_KEY'],
    homeCredentialDirs: ['.kimi-code/credentials', '.kimi/credentials'],
  },
  'kimi-code': {
    envVars: ['KIMI_API_KEY', 'MOONSHOT_API_KEY'],
    homeCredentialDirs: ['.kimi-code/credentials', '.kimi/credentials'],
  },
  'minimax-code': {
    envVars: ['MINIMAX_API_KEY'],
    homeFiles: ['.minimax/local-runtime.auth.json', '.minimax/profile.json'],
    homeCredentialDirs: ['.minimax/auth'],
  },
  'qwen-code': {
    envVars: ['DASHSCOPE_API_KEY', 'QWEN_API_KEY', 'OPENAI_API_KEY'],
    homeFiles: ['.qwen/oauth_creds.json'],
    check: ({ home }) =>
      jsonHasTruthyKey(join(home, '.qwen', 'settings.json'), [
        'selectedAuthType',
        'security',
        'apiKey',
      ])
        ? 'local settings'
        : null,
  },
  copilot: {
    envVars: ['GITHUB_TOKEN', 'GH_TOKEN', 'COPILOT_GITHUB_TOKEN'],
    homeFiles: ['.config/github-copilot/hosts.json', '.config/github-copilot/apps.json'],
    check: ({ home }) =>
      jsonHasTruthyKey(join(home, '.copilot', 'config.json'), [
        'logged_in_users',
        'last_logged_in_user',
      ])
        ? 'GitHub login'
        : null,
  },
  'grok-build': {
    envVars: ['XAI_API_KEY', 'GROK_API_KEY'],
    homeFiles: ['.grok/auth.json'],
  },
  goose: {
    envVars: ['OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY'],
    homeFiles: ['.config/goose/config.yaml', '.config/goose/profiles.yaml'],
    check: ({ env, platform }) => {
      if (platform === 'win32' && env['APPDATA']) {
        if (isNonEmptyFile(join(env['APPDATA'], 'Block', 'goose', 'config', 'config.yaml'))) {
          return 'local config';
        }
      }
      return null;
    },
  },
  'kiro-cli': {
    homeCredentialDirs: ['.kiro/credentials', '.aws/sso/cache'],
  },
  cursor: {
    envVars: ['CURSOR_API_KEY'],
    homeFiles: ['.cursor/auth.json'],
  },
  cline: {
    envVars: ['CLINE_API_KEY'],
    homeFiles: ['.cline/data/globalState.json', '.cline/secrets.json'],
  },
  'mistral-vibe': {
    envVars: ['MISTRAL_API_KEY'],
    homeFiles: ['.vibe/config.toml'],
  },
  'amp-acp': {
    envVars: ['AMP_API_KEY'],
    homeFiles: ['.local/share/amp/secrets.json', '.config/amp/settings.json'],
  },
  auggie: {
    envVars: ['AUGMENT_API_TOKEN'],
    homeFiles: ['.augment/session.json'],
  },
  kilo: {
    envVars: ['KILOCODE_API_KEY'],
    homeFiles: ['.kilocode/auth.json', '.config/kilocode/auth.json'],
  },
};

/**
 * Local installation markers for agents whose runtime may be installed in a
 * vendor-managed directory even when not symlinked on PATH.
 */
const LOCAL_INSTALL_MARKERS: Readonly<Record<string, readonly string[]>> = {
  'minimax-code': [
    '.minimax/bin/minimax.cmd',
    '.minimax/bin/minimax',
    '.minimax-code/acp-releases',
  ],
  'kimi-code': ['.kimi-code/bin/kimi.exe', '.kimi-code/bin/kimi', '.kimi-code/credentials'],
  kimi: ['.kimi-code/bin/kimi.exe', '.kimi/bin/kimi.exe', '.kimi/bin/kimi'],
};

/** Check whether a vendor-managed local installation marker exists on disk. */
export function findLocalInstallMarker(
  agentId: string,
  opts: Pick<AcpAuthDetectOptions, 'home'> = {},
): string | null {
  const canonical = canonicalAcpAgentId(agentId);
  const markers = Object.hasOwn(LOCAL_INSTALL_MARKERS, canonical)
    ? LOCAL_INSTALL_MARKERS[canonical]
    : undefined;
  if (!markers) return null;
  const home = opts.home ?? homedir();
  for (const rel of markers) {
    const full = join(home, rel);
    try {
      const info = statSync(full);
      if (info.isFile() || info.isDirectory()) return full;
    } catch {
      // continue
    }
  }
  return null;
}

/**
 * Detect whether an ACP coding agent appears authenticated on this machine.
 * Returns `'unknown'` for agents without a known local credential marker.
 */
export function detectAcpAgentAuth(
  agentId: string,
  opts: AcpAuthDetectOptions = {},
): AcpAuthCheckResult {
  const canonical = canonicalAcpAgentId(agentId);
  const rule = Object.hasOwn(AUTH_RULES, canonical) ? AUTH_RULES[canonical] : undefined;
  if (!rule) return { status: 'unknown' };

  const home = opts.home ?? homedir();
  const env = opts.env ?? process.env;
  const platform = opts.platform ?? process.platform;

  for (const envVar of rule.envVars ?? []) {
    if (env[envVar]?.trim()) {
      return { status: 'authenticated', source: envVar };
    }
  }

  for (const rel of rule.homeFiles ?? []) {
    if (isNonEmptyFile(join(home, rel))) {
      return { status: 'authenticated', source: 'local credentials' };
    }
  }

  for (const relDir of rule.homeCredentialDirs ?? []) {
    if (hasCredentialFileInDir(join(home, relDir))) {
      return { status: 'authenticated', source: 'local credentials' };
    }
  }

  if (rule.check) {
    const found = rule.check({ home, env, platform });
    if (found) return { status: 'authenticated', source: found };
  }

  return { status: 'unauthenticated' };
}
