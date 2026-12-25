/**
 * Build a sanitized child-process environment.
 *
 * The bash/exec tools and MCP stdio transports execute LLM-generated or
 * configured commands. The parent process carries provider API keys
 * (ANTHROPIC_API_KEY, OPENAI_API_KEY, ...), VCS tokens (GITHUB_TOKEN),
 * and cloud credentials. Forwarding those to a child is an exfiltration
 * vector even with `permission: 'confirm'` — a compromised MCP server
 * or a cleverly composed shell pipeline can leak secrets.
 *
 * Strategy: copy a small, explicit allowlist of variables that real builds
 * need, then copy anything else that does NOT look secret-bearing. This
 * preserves user-friendly behavior (locale, terminal, npm config) while
 * blocking the obvious leak channels. Two value-side guards back up the
 * name-based filter:
 *   - any value carrying an embedded URI credential (`scheme://user:pass@host`,
 *     e.g. `DATABASE_URL`/`REDIS_URL`/`*_DSN`) is dropped (WS-01);
 *   - `NODE_OPTIONS` is forwarded but with module-preload directives
 *     (`--require`/`--import`/`--loader`) stripped so a parent-set value can't
 *     inject code into node children (WS-02).
 *
 * Override with `WRONGSTACK_CHILD_ENV_PASSTHROUGH=1` to forward the full
 * parent environment unchanged (opt-in for advanced users who understand
 * the risk).
 */

import { hardenWin32ExecutableSearch } from './win32-exe-search.js';

const ALLOWED_KEYS = new Set<string>([
  'PATH',
  'HOME',
  'USER',
  'USERNAME',
  'LOGNAME',
  'SHELL',
  'LANG',
  'LC_ALL',
  'LC_CTYPE',
  'TERM',
  'TZ',
  'TMPDIR',
  'TEMP',
  'TMP',
  'PWD',
  'OLDPWD',
  'COMSPEC',
  'SYSTEMROOT',
  'SYSTEMDRIVE',
  'WINDIR',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMDATA',
  'APPDATA',
  'LOCALAPPDATA',
  'USERPROFILE',
  'PUBLIC',
  'PATHEXT',
]);

// Substring match against env-var names (case-insensitive). Bias toward
// false-positives — a missing var is recoverable, an exfiltrated key is not.
// Only consulted for vars NOT on the curated allowlist; PWD/PASSWD-style
// false positives there are avoided by checking allowlist first.
const SECRET_NAME_PARTS = [
  'TOKEN',
  'SECRET',
  'PASSWORD',
  'PASSWD',
  // WRONGSTACK_VAULT_PASSPHRASE is the vault KEK. Without this entry it matched
  // no rule here and fell through to the `WRONGSTACK_` prefix allow-rule, so the
  // key that protects the credential vault was forwarded to every child process
  // — including the agent's own exec/bash tools and MCP stdio servers (WS-033).
  'PASSPHRASE',
  'AUTH',
  'CRED',
  'BEARER',
  'COOKIE',
  'PRIVATE',
  // Signed tokens named for their format, not their role: GitLab's
  // CI_JOB_JWT / CI_JOB_JWT_V2 matched nothing here and rode the `CI` prefix.
  'JWT',
  // F5 (SECRETS-004): `_PAT` (personal-access-token) convention used by
  // `GH_PAT`, `DIGITALOCEAN_PAT`, `AZURE_DEVOPS_PAT`, etc. Plain
  // substring match would catch `PATH` / `PATHEXT` — the bare token
  // suffix `_PAT` is checked separately (see below) so the false
  // positives here are zero.
];

function looksSecret(name: string): boolean {
  const upper = name.toUpperCase();
  // git's env-config protocol is one unit: `GIT_CONFIG_COUNT` with
  // `GIT_CONFIG_KEY_<n>`/`GIT_CONFIG_VALUE_<n>`. The VALUE carries a secret (it
  // is value-scanned above); the KEY holds a config KEY NAME (`core.autocrlf`,
  // `http.extraHeader`) and never a credential. Stripping it while forwarding
  // COUNT/VALUE handed every child an incomplete triple, and git then dies with
  // `error: missing config key GIT_CONFIG_KEY_n` (exit 128) for every command.
  // Exempt exactly that shape; other `_KEY` names keep the heuristic.
  if (/^GIT_CONFIG_KEY_\d+$/.test(upper)) return false;
  for (const p of SECRET_NAME_PARTS) {
    if (upper.includes(p)) return true;
  }
  // F5 (SECRETS-004): match the `_PAT` personal-access-token suffix
  // on its own. A substring match would flag `PATH` / `PATHEXT`; a
  // word-boundary regex catches `GH_PAT`, `DIGITALOCEAN_PAT`,
  // `AZURE_DEVOPS_PAT`, etc. without the false positives.
  if (/(?:^|_)PAT(?:$|_)/.test(upper)) return true;
  // KEY is tricky — PUBLIC_KEY is fine to forward but most _KEY vars are
  // secrets. Require word boundary so KEYBOARD_LAYOUT etc. are not flagged.
  if (/(?:^|_)KEY(?:$|_|S$)/i.test(upper)) return true;
  if (/API[_-]?KEY/i.test(upper)) return true;
  if (/ACCESS[_-]?KEY/i.test(upper)) return true;
  if (/SESSION[_-]?ID/i.test(upper) === false && /SESSION/i.test(upper)) {
    // SESSION_ID is metadata (we set our own); other SESSION_* often holds
    // session cookies. Be conservative.
    return true;
  }
  return false;
}

/**
 * Value-side secret detection (WS-01). The name-based `looksSecret` filter
 * misses connection-string variables whose NAME is innocuous but whose VALUE
 * embeds a password — e.g. `DATABASE_URL=postgres://user:pass@host`,
 * `REDIS_URL=redis://:pass@host`, `MONGO_URI`, `AMQP_URL`, `*_DSN`. Forwarding
 * these to a child (bash/exec/MCP server) leaks the embedded credential.
 *
 * Matches a URI userinfo component that contains a password, i.e.
 * `scheme://[user]:<password>@host`. Deliberately precise: a credential-free
 * URL (`https://api.example.com`, `https://user@host` with no password) is NOT
 * matched, so non-secret `*_URL` knobs (registries, endpoints) still forward.
 */
function valueHasEmbeddedCredential(value: string): boolean {
  // scheme:// then optional user, a ':' , a non-empty password, then '@'.
  // Userinfo chars stop at '/', whitespace, ':' (separator) and '@'.
  return /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]*:[^/\s@]+@/i.test(value);
}

/**
 * Value-side detection of an HTTP credential header carried in a forwarded
 * variable — git's env config `GIT_CONFIG_VALUE_<n>="Authorization: Bearer …"`
 * (the `http.extraHeader` pattern). Matching only the `Authorization` spelling
 * forwarded every other header that carries a credential on the same channel:
 * GitLab's `PRIVATE-TOKEN` / `JOB-TOKEN` (the documented way to authenticate
 * `git` in GitLab CI), `X-API-KEY`, `X-AUTH-TOKEN`, `X-GITLAB-TOKEN` and
 * `Cookie`. The child then holds the secret verbatim — an exfiltration vector
 * this filter exists to close. Matching only the `name: value` header shape
 * keeps ordinary values (including URLs that merely mention a header name)
 * forwarded.
 */
function valueHasHeaderCredential(value: string): boolean {
  return CREDENTIAL_HEADER_RE.test(value);
}

const CREDENTIAL_HEADER_RE =
  /\b(?:proxy-)?authorization\s*:\s*\S|\b(?:private-token|job-token|x-auth-token|x-api-key|x-gitlab-token|cookie)\s*:\s*\S/i;

/**
 * Code-injection directives that turn `NODE_OPTIONS` into an RCE channel by
 * preloading an arbitrary module into every node child process (WS-02).
 */
const NODE_OPTIONS_INJECTION_FLAG = /^(?:--require|-r|--import|--loader|--experimental-loader)$/;
const NODE_OPTIONS_INJECTION_FLAG_EQ = /^(?:--require|-r|--import|--loader|--experimental-loader)=/;

function tokenizeNodeOptions(value: string): Array<{ raw: string; unquoted: string }> {
  const tokens: Array<{ raw: string; unquoted: string }> = [];
  let i = 0;
  while (i < value.length) {
    while (i < value.length && /\s/.test(value[i]!)) i++;
    if (i >= value.length) break;
    const start = i;
    let inQuotes = false;
    let unquoted = '';
    while (i < value.length) {
      const ch = value[i]!;
      if (!inQuotes && /\s/.test(ch)) break;
      if (ch === '\\' && value[i + 1] === '"') {
        unquoted += '"';
        i += 2;
        continue;
      }
      if (ch === '"') {
        inQuotes = !inQuotes;
        i++;
        continue;
      }
      unquoted += ch;
      i++;
    }
    tokens.push({ raw: value.slice(start, i), unquoted });
  }
  return tokens;
}

/**
 * Strip module-preload directives from a `NODE_OPTIONS` value while preserving
 * benign flags (`--no-warnings`, `--max-old-space-size=…`, etc.). Handles both
 * the `--require=./x.js`, `-r./x.js`, quoted, and space-separated `--require ./x.js`
 * forms. Returns the sanitized string (possibly empty).
 */
export function sanitizeNodeOptions(value: string): string {
  const tokens = tokenizeNodeOptions(value);
  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i]!;
    const unquoted = tok.unquoted;
    // Node treats `_` and `-` as interchangeable in an option NAME
    // (`--experimental_loader` ≡ `--experimental-loader`), so classify on the
    // normalized name or the underscore spelling slips past the blocklist.
    const eq = unquoted.indexOf('=');
    const name = (eq === -1 ? unquoted : unquoted.slice(0, eq)).replace(/_/g, '-');
    const normalized = eq === -1 ? name : name + unquoted.slice(eq);
    if (NODE_OPTIONS_INJECTION_FLAG_EQ.test(normalized) || /^-r.+/.test(unquoted)) continue;
    if (NODE_OPTIONS_INJECTION_FLAG.test(normalized)) {
      const next = tokens[i + 1];
      if (next && !next.unquoted.startsWith('-')) {
        i++; // also drop the following path token (--require ./x or --require "./a b/x")
      }
      continue;
    }
    kept.push(tok.raw);
  }
  return kept.join(' ');
}

export interface BuildChildEnvOptions {
  /** Session ID to inject as WRONGSTACK_SESSION_ID. */
  sessionId?: string | undefined;
  /** Additional env vars to merge (takes priority over filtered parent env). */
  extra?: NodeJS.ProcessEnv | undefined;
  /**
   * Drop the variables that select a repository, so git uses the one at the
   * child's working directory. Set it when that directory names the repository.
   */
  checkout?: boolean | undefined;
  /** The child's working directory; one of our worktrees implies `checkout`. */
  cwd?: string | undefined;
}

/**
 * What `git rev-parse --local-env-vars` lists, plus GIT_NAMESPACE. A git hook
 * and `git rebase --exec` set some of these, and git obeys them before the
 * working directory. GIT_CONFIG_COUNT and GIT_CONFIG_PARAMETERS stay: they
 * carry settings of the user (such as proxies) and select no repository.
 */
const GIT_REPOSITORY_KEYS: ReadonlySet<string> = new Set([
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_COMMON_DIR',
  'GIT_CONFIG',
  'GIT_DIR',
  'GIT_GRAFT_FILE',
  'GIT_IMPLICIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_NAMESPACE',
  'GIT_NO_REPLACE_OBJECTS',
  'GIT_OBJECT_DIRECTORY',
  'GIT_PREFIX',
  'GIT_REPLACE_REF_BASE',
  'GIT_SHALLOW_FILE',
  'GIT_WORK_TREE',
]);

const MANAGED_WORKTREE_RE = /[\\/]\.wrongstack[\\/]worktrees[\\/]/;

/**
 * Commit identity applied to every git-touching child process via the
 * `GIT_AUTHOR_*` / `GIT_COMMITTER_*` env vars. Env-var identity outranks
 * every `git config` layer (repo/global/system), so commits made by any
 * tool (git tool, bash/exec, worktree manager, plugins) carry this
 * name/email without touching the user's git config — hand-made commits
 * in a normal terminal are unaffected.
 */
export interface GitIdentity {
  name?: string | undefined;
  email?: string | undefined;
}

let gitIdentity: GitIdentity | null = null;

/**
 * Set (or clear with `null`) the git commit identity injected by
 * `buildChildEnv()`. Wired at boot from the user-level `config.git.identity`
 * (the config loader strips `git` from repo-committed in-project configs —
 * identity spoofing must not be repo-controllable) and re-applied at runtime
 * by the `/gitid` slash command.
 */
export function configureChildEnvGitIdentity(identity: GitIdentity | null | undefined): void {
  const name = identity?.name?.trim();
  const email = identity?.email?.trim();
  gitIdentity = name || email ? { name: name || undefined, email: email || undefined } : null;
}

/** Current configured git identity, or null when none is set. */
export function getChildEnvGitIdentity(): Readonly<GitIdentity> | null {
  return gitIdentity;
}

/**
 * Build a filtered child-process environment suitable for bash, exec, and
 * MCP server subprocesses. Strips API keys, tokens, and other credentials
 * while preserving system/tooling variables.
 */
export function buildChildEnv(optsOrSessionId?: BuildChildEnvOptions | string): NodeJS.ProcessEnv {
  const opts: BuildChildEnvOptions =
    typeof optsOrSessionId === 'string' ? { sessionId: optsOrSessionId } : (optsOrSessionId ?? {});

  // WRONGSTACK_CHILD_ENV_PASSTHROUGH may NOT be set via config file.
  // It is a privileged override that opt-outs the entire credential filter
  // and must only be set by the operator's shell environment (real env var,
  // not something a config file injects into process.env). Config-file
  // sources do NOT go through process.env — only the actual shell environment
  // does — so checking Object.prototype.hasOwnProperty.call(process.env, ...)
  // is sufficient to exclude config-driven values.
  const hasOwn = Object.hasOwn(process.env, 'WRONGSTACK_CHILD_ENV_PASSTHROUGH');
  const legacyHasOwn = Object.hasOwn(process.env, 'WRONGSTACK_BASH_ENV_PASSTHROUGH');
  const passthrough =
    (hasOwn && process.env['WRONGSTACK_CHILD_ENV_PASSTHROUGH'] === '1') ||
    (legacyHasOwn && process.env['WRONGSTACK_BASH_ENV_PASSTHROUGH'] === '1');
  if (passthrough && !process.env['CI']) {
    console.warn(
      '[agent] WARNING: WRONGSTACK_*_ENV_PASSTHROUGH=1 is active —\n' +
        '  all parent env vars (including API keys) forwarded to child processes.\n' +
        '  Do not use on shared or multi-tenant systems.',
    );
  }
  const out: NodeJS.ProcessEnv = {};

  // The CLI entry defaults NODE_ENV=production (so React/Ink resolve their
  // production builds — see cli-main) and marks the injection with this
  // flag. The injected value must NOT reach children: NODE_ENV=production
  // makes `pnpm install` skip devDependencies and flips test-runner
  // behavior. Strip both vars whenever the flag says wrongstack set them —
  // a NODE_ENV genuinely exported by the operator's shell (flag absent)
  // is forwarded unchanged. Applies in passthrough mode too: passthrough
  // means "the operator's real environment", which this value is not.
  const nodeEnvDefaulted = process.env['WRONGSTACK_NODE_ENV_DEFAULTED'] === '1';

  for (const [k, v] of Object.entries(process.env)) {
    if (v === undefined) continue;
    if (nodeEnvDefaulted && (k === 'NODE_ENV' || k === 'WRONGSTACK_NODE_ENV_DEFAULTED')) continue;
    if (passthrough) {
      out[k] = v;
      continue;
    }
    const upper = k.toUpperCase();
    // 0. Strip any value with an embedded URI credential (user:pass@host),
    //    regardless of the variable name (WS-01). Applied before the allowlist
    //    so even a "system" name carrying a connection string is caught.
    if (valueHasEmbeddedCredential(v) || valueHasHeaderCredential(v)) continue;
    // 1. Forward names on the explicit allowlist — these are well-known
    //    non-secret system variables (PATH, HOME, LANG, ...).
    // Agora's restricted opener is intended for children, unlike report handles.
    if (
      ALLOWED_KEYS.has(upper) ||
      upper === 'BROWSER' ||
      upper === 'AGORA_OPEN_URL_SOCKET' ||
      upper === 'AGORA_OPEN_URL_TOKEN'
    ) {
      out[k] = v;
      continue;
    }
    // 2. Strip anything that looks like a secret.
    if (looksSecret(upper)) continue;
    // NODE_OPTIONS is forwarded (builds rely on flags like --no-warnings) but
    // module-preload directives (--require/--import/--loader) are stripped —
    // they would let a parent-set NODE_OPTIONS inject code into every node
    // child (WS-02 defense-in-depth).
    if (upper === 'NODE_OPTIONS') {
      const sanitized = sanitizeNodeOptions(v);
      if (sanitized) out[k] = sanitized;
      continue;
    }
    // 3. Forward tooling-prefixed vars that builds commonly need, unless
    //    they already failed the secret check above.
    if (
      upper.startsWith('NODE_') ||
      upper.startsWith('NPM_') ||
      upper.startsWith('PNPM_') ||
      upper.startsWith('YARN_') ||
      upper.startsWith('GIT_') ||
      upper.startsWith('CI') ||
      upper.startsWith('XDG_') ||
      // Our own non-secret knobs (WRONGSTACK_HOME, WRONGSTACK_SESSION_ID, …).
      // Secrets never live in WRONGSTACK_* env vars (they're in the encrypted
      // vault). Forwarding keeps child wstack processes — e.g. ones spawned
      // by the test suite — inside the same redirected global root.
      upper.startsWith('WRONGSTACK_') ||
      upper === 'EDITOR' ||
      upper === 'VISUAL' ||
      upper === 'PAGER'
    ) {
      out[k] = v;
    }
  }

  if (opts.checkout || MANAGED_WORKTREE_RE.test(opts.cwd ?? '')) {
    for (const key of Object.keys(out)) {
      if (GIT_REPOSITORY_KEYS.has(key.toUpperCase())) delete out[key];
    }
  }

  // Configured commit identity. Applied in passthrough mode too — it is the
  // operator's explicit intent, not a parent-env leak. Placed BEFORE the
  // extras merge so a caller-provided GIT_* override still wins.
  if (gitIdentity) {
    if (gitIdentity.name) {
      out['GIT_AUTHOR_NAME'] = gitIdentity.name;
      out['GIT_COMMITTER_NAME'] = gitIdentity.name;
    }
    if (gitIdentity.email) {
      out['GIT_AUTHOR_EMAIL'] = gitIdentity.email;
      out['GIT_COMMITTER_EMAIL'] = gitIdentity.email;
    }
  }

  // Merge explicit extras AFTER filtering. Callers MUST treat `opts.extra`
  // as a small, user-authored allowlist (e.g. MCP server tokens, LSP env
  // overrides from config). Do NOT pass `process.env` or any object derived
  // from it — that would defeat the parent-env scrub above. The secret
  // filter is intentionally skipped here so legitimate secret-bearing
  // tokens the user explicitly configured can still reach the child.
  if (opts.extra) {
    Object.assign(out, opts.extra);
  }

  // WS-2026-09-15-NV1: forced AFTER the extras merge and in passthrough mode
  // too, so neither a caller nor the parent environment can switch it off.
  // cmd.exe reads this from its OWN environment when resolving `call "<bare>"`
  // (every `.cmd` shim, e.g. stdio MCP servers), and our daemons read it to
  // harden their own libuv spawns. It used to be dropped here — it is on no
  // allowlist — which stripped even an operator-set mitigation.
  hardenWin32ExecutableSearch(out);

  if (opts.sessionId) out['WRONGSTACK_SESSION_ID'] = opts.sessionId.replace(/\\/g, '/');
  return out;
}
