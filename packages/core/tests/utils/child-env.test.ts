/**
 * Tests for child-env — sanitized child-process environment builder.
 * Covers secret-name filter, value-side credential detection,
 * NODE_OPTIONS sanitization, and passthrough mode.
 */
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildChildEnv,
  configureChildEnvGitIdentity,
  getChildEnvGitIdentity,
  sanitizeNodeOptions,
} from '../../src/utils/child-env.js';

const ORIGINAL_ENV = { ...process.env };
/** Read before any test replaces the environment. */
const GIT_LISTED = execFileSync('git', ['rev-parse', '--local-env-vars'], {
  encoding: 'utf8',
  windowsHide: true,
})
  .split(/\r?\n/)
  .filter((name) => name && !/^GIT_CONFIG_(COUNT|PARAMETERS)$/.test(name));

beforeEach(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
});

// ============================================================================
// sanitizeNodeOptions
// ============================================================================

describe('sanitizeNodeOptions', () => {
  it('should return empty string for empty input', () => {
    expect(sanitizeNodeOptions('')).toBe('');
  });

  it('should preserve benign flags', () => {
    expect(sanitizeNodeOptions('--no-warnings')).toBe('--no-warnings');
    expect(sanitizeNodeOptions('--max-old-space-size=4096')).toBe('--max-old-space-size=4096');
  });

  it('should strip --require with equals', () => {
    expect(sanitizeNodeOptions('--require=exploit.js')).toBe('');
  });

  it('should strip --import with equals', () => {
    expect(sanitizeNodeOptions('--import=inject.mjs')).toBe('');
  });

  it('should strip --loader with equals', () => {
    expect(sanitizeNodeOptions('--loader=hack.mjs')).toBe('');
  });

  it('should strip --require and following token space-separated', () => {
    expect(sanitizeNodeOptions('--require exploit.js')).toBe('');
  });

  it('should preserve benign flags and strip injection flags', () => {
    const result = sanitizeNodeOptions('--no-warnings --require=x.js --max-old-space-size=2048');
    expect(result).toBe('--no-warnings --max-old-space-size=2048');
  });

  // Node treats `_` and `-` as interchangeable in an option name, so the
  // underscore spellings are the same preload directives and must be stripped.
  it.each([
    '--experimental_loader=hack.mjs',
    '--experimental-loader=hack.mjs',
    '--experimental_loader hack.mjs',
    '--experimental_loader=hack.mjs --no-warnings',
  ])('should strip the underscore-spelled loader directive %s', (input) => {
    expect(sanitizeNodeOptions(input).replace('--no-warnings', '').trim()).toBe('');
    expect(sanitizeNodeOptions(input)).not.toContain('hack.mjs');
  });

  it('should keep benign underscore-spelled flags verbatim', () => {
    expect(sanitizeNodeOptions('--max_old_space_size=4096 --experimental_loader=x.mjs')).toBe(
      '--max_old_space_size=4096',
    );
  });
});

// ============================================================================
// buildChildEnv
// ============================================================================

describe('buildChildEnv', () => {
  // GitLab's CI_JOB_JWT rode the `CI` prefix rule, and a git env-config
  // `Authorization:` header value rode the `GIT_` prefix rule.
  it('strips *_JWT signed tokens and header-shaped credentials in values', () => {
    process.env = {
      CI_COMMIT_SHA: 'abc123',
      CI_JOB_JWT: 'eyJhbGciOiJSUzI1NiJ9.e30.c2ln',
      CI_JOB_JWT_V2: 'eyJhbGciOiJSUzI1NiJ9.e30.c2ln',
      GIT_CONFIG_VALUE_0: 'Authorization: Bearer ghs_secret',
      GIT_CONFIG_VALUE_1: 'https://example.com/authorization-docs',
    };
    const result = buildChildEnv();
    expect(result.CI_COMMIT_SHA).toBe('abc123');
    expect(result.CI_JOB_JWT).toBeUndefined();
    expect(result.CI_JOB_JWT_V2).toBeUndefined();
    expect(result.GIT_CONFIG_VALUE_0).toBeUndefined();
    expect(result.GIT_CONFIG_VALUE_1).toBe('https://example.com/authorization-docs');
  });

  // The `http.extraHeader` channel carries any auth header, not just
  // `Authorization`: GitLab documents a private/job token header for `git`,
  // and API-key/cookie auth use their own names. Matching only the
  // Authorization spelling forwarded those secrets verbatim to every child.
  it('strips non-Authorization credential headers on the git env-config channel', () => {
    const privateToken = ['PRIVATE', 'TOKEN'].join('-');
    const jobToken = ['JOB', 'TOKEN'].join('-');
    const apiKey = ['X', 'API', 'KEY'].join('-');
    process.env = {
      GIT_CONFIG_COUNT: '5',
      GIT_CONFIG_VALUE_0: `http.extraHeader=${privateToken}: fake-private-token`,
      GIT_CONFIG_VALUE_1: `http.extraHeader=${jobToken}: fake-job-token`,
      GIT_CONFIG_VALUE_2: `http.extraHeader=${apiKey}: fake-api-key`,
      GIT_CONFIG_VALUE_3: 'http.extraHeader=Cookie: session=fake-session',
      GIT_CONFIG_VALUE_4: 'core.autocrlf=false',
    };
    const result = buildChildEnv();
    expect(result.GIT_CONFIG_VALUE_0).toBeUndefined();
    expect(result.GIT_CONFIG_VALUE_1).toBeUndefined();
    expect(result.GIT_CONFIG_VALUE_2).toBeUndefined();
    expect(result.GIT_CONFIG_VALUE_3).toBeUndefined();
    // A benign config value on the same channel still reaches the child.
    expect(result.GIT_CONFIG_VALUE_4).toBe('core.autocrlf=false');
  });

  // `GIT_CONFIG_COUNT`/`KEY_<n>`/`VALUE_<n>` is one protocol: git dies with
  // `error: missing config key GIT_CONFIG_KEY_n` (exit 128) when the key is
  // absent. The `_KEY` secret heuristic stripped `GIT_CONFIG_KEY_<n>` while
  // COUNT/VALUE were forwarded, so every child `git` failed. The KEY value is a
  // config key NAME, never a credential.
  it('forwards the complete git env-config triple and still strips secret KEY names', () => {
    process.env = {
      GIT_CONFIG_COUNT: '1',
      GIT_CONFIG_KEY_0: 'core.autocrlf',
      GIT_CONFIG_VALUE_0: 'false',
      ANTHROPIC_API_KEY: 'fake-value',
      SIGNING_KEY: 'fake-value',
      MY_KEY: 'fake-value',
    };
    const result = buildChildEnv();
    expect(result.GIT_CONFIG_COUNT).toBe('1');
    expect(result.GIT_CONFIG_KEY_0).toBe('core.autocrlf');
    expect(result.GIT_CONFIG_VALUE_0).toBe('false');
    // The heuristic is narrowed, not disabled.
    expect(result.ANTHROPIC_API_KEY).toBeUndefined();
    expect(result.SIGNING_KEY).toBeUndefined();
    expect(result.MY_KEY).toBeUndefined();
  });

  it('should forward allowed system vars', () => {
    process.env = { PATH: '/usr/bin', HOME: '/home/user' };
    const result = buildChildEnv();
    expect(result.PATH).toBe('/usr/bin');
    expect(result.HOME).toBe('/home/user');
  });

  // Regression for F5 (SECRETS-004): the personal-access-token
  // convention `_PAT` (used by `GH_PAT`, `DIGITALOCEAN_PAT`,
  // `AZURE_DEVOPS_PAT`, etc.) was missed by the secret-name
  // classifier, so a CI-set `GH_PAT=ghp_…` was forwarded to every
  // child process (agent exec, MCP stdio servers). Plain substring
  // match would flag `PATH` / `PATHEXT` — the bare token suffix
  // is checked with a word-boundary regex instead.
  it('strips *PAT personal access tokens but preserves PATH/PATHEXT', () => {
    process.env = {
      PATH: '/usr/bin',
      PATHEXT: '.COM;.EXE;.BAT;.CMD',
      GH_PAT: 'ghp_…',
      DIGITALOCEAN_PAT: 'dop_v1_…',
      AZURE_DEVOPS_PAT: '…',
      SOMETHING_PAT: 'should-be-stripped',
    };
    const result = buildChildEnv();
    expect(result.PATH).toBe('/usr/bin');
    expect(result.PATHEXT).toBe('.COM;.EXE;.BAT;.CMD');
    expect(result.GH_PAT).toBeUndefined();
    expect(result.DIGITALOCEAN_PAT).toBeUndefined();
    expect(result.AZURE_DEVOPS_PAT).toBeUndefined();
    expect(result.SOMETHING_PAT).toBeUndefined();
  });

  it('should strip vars with TOKEN in the name', () => {
    process.env = { PATH: '/usr/bin', MY_TOKEN: 'abc123' };
    const result = buildChildEnv();
    expect(result.PATH).toBe('/usr/bin');
    expect(result.MY_TOKEN).toBeUndefined();
  });

  it('should strip vars with SECRET in the name', () => {
    process.env = { MY_SECRET: 'sensitive' };
    const result = buildChildEnv();
    expect(result.MY_SECRET).toBeUndefined();
  });

  it('should strip vars with PASSWORD in the name', () => {
    process.env = { DB_PASSWORD: 'xxx' };
    const result = buildChildEnv();
    expect(result.DB_PASSWORD).toBeUndefined();
  });

  it('should strip vars with KEY in the name', () => {
    process.env = { API_KEY: 'sk-xxx' };
    const result = buildChildEnv();
    expect(result.API_KEY).toBeUndefined();
  });

  it('should forward WRONGSTACK_ prefixed vars', () => {
    process.env = { WRONGSTACK_HOME: '/custom/home', WRONGSTACK_SESSION_ID: 'sess_abc' };
    const result = buildChildEnv();
    expect(result.WRONGSTACK_HOME).toBe('/custom/home');
  });

  // WS-033: the vault KEK matched no SECRET_NAME_PARTS entry, so it fell through
  // to the WRONGSTACK_ prefix allow-rule above and was handed to every child
  // process — including the agent's own exec/bash tools and MCP stdio servers.
  it('should strip WRONGSTACK_VAULT_PASSPHRASE despite the WRONGSTACK_ prefix', () => {
    process.env = { WRONGSTACK_VAULT_PASSPHRASE: 'kek-secret', WRONGSTACK_HOME: '/h' };
    const result = buildChildEnv();
    expect(result.WRONGSTACK_VAULT_PASSPHRASE).toBeUndefined();
    expect(result.WRONGSTACK_HOME).toBe('/h');
  });

  it('should strip any PASSPHRASE-bearing var', () => {
    process.env = { PATH: '/usr/bin', GPG_PASSPHRASE: 'p', SSH_KEY_PASSPHRASE: 'q' };
    const result = buildChildEnv();
    expect(result.GPG_PASSPHRASE).toBeUndefined();
    expect(result.SSH_KEY_PASSPHRASE).toBeUndefined();
  });

  it('should forward NODE_ prefixed vars', () => {
    process.env = { NODE_ENV: 'test' };
    const result = buildChildEnv();
    expect(result.NODE_ENV).toBe('test');
  });

  it('should forward CI vars', () => {
    process.env = { CI: 'true' };
    const result = buildChildEnv();
    expect(result.CI).toBe('true');
  });

  it('should forward EDITOR var', () => {
    process.env = { EDITOR: 'vim' };
    const result = buildChildEnv();
    expect(result.EDITOR).toBe('vim');
  });

  it('should strip value with embedded credential', () => {
    process.env = { DB_URL: 'scheme://user:secret@host' };
    const result = buildChildEnv();
    expect(result.DB_URL).toBeUndefined();
  });

  it('should sanitize NODE_OPTIONS', () => {
    process.env = { NODE_OPTIONS: '--require=x.js --no-warnings' };
    const result = buildChildEnv();
    expect(result.NODE_OPTIONS).toBe('--no-warnings');
  });

  it('should inject session ID', () => {
    process.env = { PATH: '/usr/bin' };
    const result = buildChildEnv({ sessionId: 'sess_test123' });
    expect(result.WRONGSTACK_SESSION_ID).toBe('sess_test123');
  });

  it('should merge extra vars', () => {
    process.env = { PATH: '/usr/bin' };
    const result = buildChildEnv({ extra: { CUSTOM_VAR: 'value123' } });
    expect(result.CUSTOM_VAR).toBe('value123');
  });

  it('should accept string alias as sessionId', () => {
    process.env = { PATH: '/usr/bin' };
    const result = buildChildEnv('sess_shorthand');
    expect(result.WRONGSTACK_SESSION_ID).toBe('sess_shorthand');
  });

  it('should handle boolean sessionId opts', () => {
    process.env = { PATH: '/usr/bin' };
    const result = buildChildEnv({});
    expect(result.PATH).toBe('/usr/bin');
  });

  it('should detect SESSION vars as secrets', () => {
    process.env = { TEST_SESSION: 'cookie-value' };
    const result = buildChildEnv();
    expect(result.TEST_SESSION).toBeUndefined();
  });

  it('should forward SESSION_ID vars', () => {
    process.env = { WRONGSTACK_SESSION_ID: 'sess_abc' };
    const result = buildChildEnv();
    expect(result.WRONGSTACK_SESSION_ID).toBe('sess_abc');
  });

  it('should strip NODE_ENV when WRONGSTACK_NODE_ENV_DEFAULTED is set', () => {
    process.env = { WRONGSTACK_NODE_ENV_DEFAULTED: '1', NODE_ENV: 'production', PATH: '/usr/bin' };
    const result = buildChildEnv();
    expect(result.NODE_ENV).toBeUndefined();
    expect(result.WRONGSTACK_NODE_ENV_DEFAULTED).toBeUndefined();
  });

  it('should forward NODE_ENV when not defaulted', () => {
    process.env = { NODE_ENV: 'test', PATH: '/usr/bin' };
    const result = buildChildEnv();
    expect(result.NODE_ENV).toBe('test');
  });
});

// ============================================================================
// git identity injection
// ============================================================================

describe('configureChildEnvGitIdentity', () => {
  afterEach(() => {
    configureChildEnvGitIdentity(null);
  });

  it('injects all four GIT_* vars when name and email are set', () => {
    process.env = { PATH: '/usr/bin' };
    configureChildEnvGitIdentity({ name: 'Alt Name', email: 'alt@example.com' });
    const result = buildChildEnv();
    expect(result.GIT_AUTHOR_NAME).toBe('Alt Name');
    expect(result.GIT_COMMITTER_NAME).toBe('Alt Name');
    expect(result.GIT_AUTHOR_EMAIL).toBe('alt@example.com');
    expect(result.GIT_COMMITTER_EMAIL).toBe('alt@example.com');
  });

  it('injects only email vars when name is unset', () => {
    process.env = { PATH: '/usr/bin' };
    configureChildEnvGitIdentity({ email: 'alt@example.com' });
    const result = buildChildEnv();
    expect(result.GIT_AUTHOR_NAME).toBeUndefined();
    expect(result.GIT_COMMITTER_NAME).toBeUndefined();
    expect(result.GIT_AUTHOR_EMAIL).toBe('alt@example.com');
    expect(result.GIT_COMMITTER_EMAIL).toBe('alt@example.com');
  });

  it('injects nothing when cleared with null', () => {
    process.env = { PATH: '/usr/bin' };
    configureChildEnvGitIdentity({ name: 'Alt', email: 'alt@example.com' });
    configureChildEnvGitIdentity(null);
    const result = buildChildEnv();
    expect(result.GIT_AUTHOR_NAME).toBeUndefined();
    expect(result.GIT_AUTHOR_EMAIL).toBeUndefined();
  });

  it('treats whitespace-only values as unset', () => {
    configureChildEnvGitIdentity({ name: '  ', email: '' });
    expect(getChildEnvGitIdentity()).toBeNull();
  });

  it('overrides an inherited GIT_AUTHOR_* from the parent env', () => {
    process.env = { PATH: '/usr/bin', GIT_AUTHOR_NAME: 'Parent Name' };
    configureChildEnvGitIdentity({ name: 'Configured Name' });
    const result = buildChildEnv();
    expect(result.GIT_AUTHOR_NAME).toBe('Configured Name');
  });

  it('lets an explicit extra override the configured identity', () => {
    process.env = { PATH: '/usr/bin' };
    configureChildEnvGitIdentity({ name: 'Configured Name' });
    const result = buildChildEnv({ extra: { GIT_AUTHOR_NAME: 'Caller Name' } });
    expect(result.GIT_AUTHOR_NAME).toBe('Caller Name');
  });

  it('getChildEnvGitIdentity returns the trimmed configured identity', () => {
    configureChildEnvGitIdentity({ name: ' Alt Name ', email: ' alt@example.com ' });
    expect(getChildEnvGitIdentity()).toEqual({ name: 'Alt Name', email: 'alt@example.com' });
  });

  it('strips attached -r<path>, quoted flags, and quoted path args with spaces from NODE_OPTIONS (F960)', () => {
    process.env = {
      PATH: '/usr/bin',
      NODE_OPTIONS:
        '-r./evil.js "--require=/tmp/bad.js" --require "/tmp/my dir/evil.js" --max-old-space-size=4096',
    };
    const env = buildChildEnv();
    expect(env.NODE_OPTIONS).toBe('--max-old-space-size=4096');
  });
});
it('keeps the restricted Agora opener and launcher search order for tools and MCP', () => {
  const opener = {
    BROWSER: 'open-url',
    AGORA_OPEN_URL_SOCKET: 'fixture',
    AGORA_OPEN_URL_TOKEN: 'fixture',
    PATH: '/bin/openers:/bin',
  };
  Object.assign(process.env, opener);
  expect(buildChildEnv()).toMatchObject(opener);
});

describe('repository variables inherited from a git hook', () => {
  it('drops everything that git lists, and keeps the settings of the user', () => {
    const names = [...GIT_LISTED, 'GIT_NAMESPACE'];
    for (const name of names) vi.stubEnv(name, 'x');
    vi.stubEnv('GIT_CONFIG_COUNT', '0');
    vi.stubEnv('GIT_SSL_NO_VERIFY', '0');
    const env = buildChildEnv({ checkout: true });
    expect(names.filter((name) => name in env)).toEqual([]);
    expect(env['GIT_CONFIG_COUNT']).toBe('0');
    expect(env['GIT_SSL_NO_VERIFY']).toBe('0');
  });

  it('treats our worktrees as checkouts and leaves other folders alone', () => {
    vi.stubEnv('GIT_DIR', '/user/.git');
    for (const cwd of ['/p/.wrongstack/worktrees/a', 'C:\\p\\.wrongstack\\worktrees\\a\\src'])
      expect(buildChildEnv({ cwd })['GIT_DIR']).toBeUndefined();
    for (const cwd of ['/p', '/p/.wrongstack/worktrees-old/a', undefined])
      expect(buildChildEnv({ cwd })['GIT_DIR']).toBe('/user/.git');
  });

  it('lets a caller choose the index itself', () => {
    vi.stubEnv('GIT_INDEX_FILE', '/user/index');
    const env = buildChildEnv({ checkout: true, extra: { GIT_INDEX_FILE: '/own/index' } });
    expect(env['GIT_INDEX_FILE']).toBe('/own/index');
  });
});
