import type { MCPServerConfig } from '@wrongstack/contracts/types/config';
import * as recommended from '@wrongstack/contracts/types/mcp-presets';

/**
 * Built-in MCP server presets available to all WrongStack users out of the box.
 * These servers must be explicitly enabled in config (disabled by default).
 *
 * To enable: set `mcpServers: { serverName: { enabled: true } }` in your config.
 *
 * Some servers require environment variables or additional config — see notes below.
 *
 * Transport types:
 *   stdio       — spawns a local npm package binary via child_process
 *   sse         — HTTP SSE endpoint (client POSTs requests)
 *   streamable-http — session-based HTTP with NDJSON responses
 */

/** Filesystem access: read, write, list, search, tree. Good for exploring projects. */
export const filesystemServer = recommended.filesystemServer;

/** GitHub API: issues, PRs, repos, search, file operations. Requires GITHUB_PERSONAL_ACCESS_TOKEN. */
export const githubServer = (): MCPServerConfig => ({
  name: 'github',
  description:
    'GitHub API — issues, PRs, repos, search, file ops (requires GITHUB_PERSONAL_ACCESS_TOKEN). Deprecated package: prefer github-official',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-github'],
  passthroughEnv: ['GITHUB_PERSONAL_ACCESS_TOKEN', 'GITHUB_TOKEN'],
  permission: 'confirm',
});

/**
 * GitHub — GitHub's own MCP server, hosted by GitHub. Replaces the archived
 * `@modelcontextprotocol/server-github` (deprecated on npm: "Archived and
 * unmaintained; no security guarantees"), which the `github` preset still runs
 * so existing configs keep their behavior (ADR-005).
 *
 * Remote: tool calls and the token go to GitHub's hosted endpoint, not to a
 * local process. The hosted endpoint does not serve GitHub Enterprise Server;
 * those users run GitHub's local server instead. Requires a personal access
 * token in GITHUB_PERSONAL_ACCESS_TOKEN, sent as a bearer token.
 */
export const githubOfficialServer = recommended.githubOfficialServer;

/**
 * Context7 — codebase-aware documentation and Q&A using context from your code.
 * Live documentation for any library, grounded in your actual versions.
 */
export const context7Server = recommended.context7Server;

/**
 * Brave Search — web search via Brave Browser's API.
 * Requires BRAVE_SEARCH_API_KEY. Free tier: 2,000 queries/month.
 * Sign up at https://api.search.brave.com/
 */
export const braveSearchServer = (): MCPServerConfig => ({
  name: 'brave-search',
  description:
    'Web search (Brave). Requires BRAVE_SEARCH_API_KEY. Deprecated package: prefer brave-search-official',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-brave-search'],
  passthroughEnv: ['BRAVE_SEARCH_API_KEY'],
  permission: 'confirm',
});

/**
 * Brave Search — Brave's own MCP server (`@brave/brave-search-mcp-server`).
 * Replaces the archived `@modelcontextprotocol/server-brave-search`, which the
 * `brave-search` preset still runs so existing configs keep working (ADR-005).
 *
 * The official server reads its key from BRAVE_API_KEY, not the
 * BRAVE_SEARCH_API_KEY the old preset forwards, so this is a separate preset
 * rather than a swap that would leave existing users without a key.
 */
export const braveSearchOfficialServer = recommended.braveSearchOfficialServer;

/** GitLab API: issues, PRs, repos, search, file operations. Requires GITLAB_PERSONAL_ACCESS_TOKEN. */
export const gitlabServer = (): MCPServerConfig => ({
  name: 'gitlab',
  description:
    'GitLab API — issues, merge requests, projects (requires GITLAB_PERSONAL_ACCESS_TOKEN). Deprecated package: prefer gitlab-official',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-gitlab'],
  passthroughEnv: ['GITLAB_PERSONAL_ACCESS_TOKEN', 'GITLAB_API_URL'],
  permission: 'confirm',
});

/**
 * GitLab — GitLab's own MCP server at /api/v4/mcp (GA, every tier). Replaces
 * the archived `@modelcontextprotocol/server-gitlab`, which the `gitlab` preset
 * still runs so existing configs keep working (ADR-005).
 *
 * Remote: tool calls and the token go to gitlab.com. Self-managed users set
 * `url` to their instance. GitLab rejects legacy personal, project and group
 * access tokens here, so the token is read from its own variable,
 * GITLAB_MCP_TOKEN: a fine-grained personal access token with the MCP tool
 * resource and Execute permission (or an OAuth token with the `mcp` scope).
 * MCP access must also be allowed for the top-level group (gitlab.com) or the
 * instance (self-managed).
 */
export const gitlabOfficialServer = recommended.gitlabOfficialServer;

/**
 * PostgreSQL — database inspection and read-only query execution.
 * Provided by @modelcontextprotocol/server-postgres.
 */
export const postgresServer = (): MCPServerConfig => ({
  name: 'postgres',
  description:
    'PostgreSQL database access — schema inspection and read-only queries. Deprecated package: archived upstream, no security fixes',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-postgres'],
  passthroughEnv: ['DATABASE_URL', 'POSTGRES_CONNECTION_STRING'],
  permission: 'confirm',
});

/**
 * SQLite — database inspection and SQL execution via mcp-server-sqlite.
 */
export const sqliteServer = (): MCPServerConfig => ({
  name: 'sqlite',
  description: 'SQLite database inspection and queries (mcp-server-sqlite)',
  transport: 'stdio',
  command: 'uvx',
  args: ['mcp-server-sqlite@2025.4.25', '--db-path', './database.db'],
  permission: 'confirm',
});

/**
 * Git — local repository operations, diffs, log, commit via mcp-server-git.
 */
export const gitServer = (): MCPServerConfig => ({
  name: 'git',
  description: 'Git repository inspection, diffs, log, commit (mcp-server-git)',
  transport: 'stdio',
  command: 'uvx',
  args: ['mcp-server-git@2026.12.11', '--repository', '.'],
  permission: 'confirm',
});

/**
 * Memory — Knowledge Graph based persistent memory across conversations.
 * Provided by @modelcontextprotocol/server-memory.
 */
export const memoryServer = (): MCPServerConfig => ({
  name: 'memory',
  description: 'Knowledge Graph persistent memory (@modelcontextprotocol/server-memory)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-memory@2.2.3'],
  // Persistent cross-conversation memory is a write surface the operator should
  // see at least once, and it is reached through the same npx path as every
  // other preset (security-check 2026-09-17).
  permission: 'confirm',
});

/**
 * Sequential Thinking — dynamic and reflective problem-solving tool.
 * Provided by @modelcontextprotocol/server-sequential-thinking.
 */
export const sequentialThinkingServer = (): MCPServerConfig => ({
  name: 'sequential-thinking',
  description:
    'Sequential thinking and problem solving (@modelcontextprotocol/server-sequential-thinking)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-sequential-thinking@2.2.1'],
  // Lowest-risk of the three (no network, no filesystem), changed with them so
  // the newly added presets share one posture rather than three
  // (security-check 2026-09-17).
  permission: 'confirm',
});

/**
 * Puppeteer — browser automation via @modelcontextprotocol/server-puppeteer.
 */
export const puppeteerServer = (): MCPServerConfig => ({
  name: 'puppeteer',
  description:
    'Browser automation via Puppeteer (navigate, click, screenshot, evaluate). Deprecated package: prefer playwright',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-puppeteer'],
  permission: 'confirm',
});

/**
 * Docker — container and image management, logs, monitoring via docker-mcp.
 */
export const dockerServer = (): MCPServerConfig => ({
  name: 'docker',
  description: 'Docker container, image, and log management (docker-mcp)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'docker-mcp@1.0.0'],
  permission: 'confirm',
});

/**
 * Fetch — web page fetcher and markdown conversion via mcp-server-fetch.
 */
export const fetchServer = (): MCPServerConfig => ({
  name: 'fetch',
  description: 'Web page fetching and markdown conversion (mcp-server-fetch)',
  transport: 'stdio',
  command: 'uvx',
  args: ['mcp-server-fetch@2026.12.11'],
  // `confirm`, unlike the other read-only-looking presets: this server fetches
  // arbitrary URLs WITHOUT the SSRF controls in tools/src/_fetch-guard.ts that
  // the built-in `fetch` tool is held to — no private/loopback/metadata block,
  // no per-hop redirect revalidation, no pinned-resolution dial. Running it
  // unprompted would give prompt injection a cleaner egress path than the
  // guarded tool it superficially resembles (security-check 2026-09-17).
  permission: 'confirm',
});

/**
 * Sentry — error and crash tracking via Sentry's own `@sentry/mcp-server`
 * (published by Sentry, requires Node 22.15+). Requires SENTRY_AUTH_TOKEN, or a
 * stored login from `npx -y @sentry/mcp-server auth login`. Replaced an
 * unverified single-maintainer `sentry-mcp` package (ADR-005).
 */
export const sentryServer = (): MCPServerConfig => ({
  name: 'sentry',
  description: 'Sentry error and crash tracking (@sentry/mcp-server, requires SENTRY_AUTH_TOKEN)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@sentry/mcp-server@4.8.0'],
  passthroughEnv: ['SENTRY_AUTH_TOKEN'],
  permission: 'confirm',
});

/**
 * Block / Postgres database access preset (alias for postgresServer).
 * Uses official @modelcontextprotocol/server-postgres.
 */
export const blockServer = (): MCPServerConfig => ({
  ...postgresServer(),
  name: 'block',
  description:
    'Postgres database access via SQL (@modelcontextprotocol/server-postgres). Deprecated package: archived upstream, no security fixes',
});

/**
 * EverArt — AI image generation via various providers.
 * Requires EVERART_API_KEY.
 */
export const everArtServer = (): MCPServerConfig => ({
  name: 'everart',
  description:
    'AI image generation (EverArt). Requires EVERART_API_KEY. Deprecated package: no longer supported on npm',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-everart'],
  passthroughEnv: ['EVERART_API_KEY'],
  permission: 'confirm',
});

/**
 * Slack — messaging, channels, search.
 * Requires SLACK_BOT_TOKEN and either SLACK_TEAM_ID or SLACK_USER_TOKEN.
 */
export const slackServer = (): MCPServerConfig => ({
  name: 'slack',
  description:
    'Slack — messaging, channels, search. Requires SLACK_BOT_TOKEN + SLACK_TEAM_ID. Deprecated package: no longer supported on npm',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-slack'],
  passthroughEnv: ['SLACK_BOT_TOKEN', 'SLACK_TEAM_ID'],
  permission: 'confirm',
});

/**
 * AWS knowledge base & API management — EC2, S3, Lambda, IAM, CloudFormation, CloudWatch.
 * Provided by @yawlabs/aws-mcp. Requires AWS credentials in environment or AWS SSO.
 */
export const awsServer = recommended.awsServer;

/**
 * Google Maps — directions, distance matrix, geocoding, places.
 * Requires GOOGLE_MAPS_API_KEY.
 */
export const googleMapsServer = (): MCPServerConfig => ({
  name: 'google-maps',
  description:
    'Google Maps — directions, geocoding, places. Requires GOOGLE_MAPS_API_KEY. Deprecated package: no longer supported on npm',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-google-maps'],
  passthroughEnv: ['GOOGLE_MAPS_API_KEY'],
  permission: 'confirm',
});

/**
 * Sentinel — security vulnerability scanning.
 * @deprecated sentinel.ai endpoint is unmaintained. Preserved for backward compatibility.
 */
export const sentinelServer = (): MCPServerConfig => ({
  name: 'sentinel',
  description: 'Security vulnerability scanning (Sentinel)',
  transport: 'streamable-http',
  url: 'https://mcp.sentinel.ai',
  permission: 'deny', // security tool — require explicit confirmation
});

/**
 * Z.AI Vision MCP — image understanding fallback for text-only models.
 * Requires Z_AI_API_KEY. Tools are read-only and safe to run automatically.
 */
export const zaiVisionServer = recommended.zaiVisionServer;

/** Z.AI Coding Plan Web Search — remote, read-only search capability. */
export const zaiWebSearchServer = recommended.zaiWebSearchServer;

/** Z.AI Coding Plan Web Reader — remote, read-only webpage extraction. */
export const zaiWebReaderServer = recommended.zaiWebReaderServer;

/**
 * Playwright — browser automation: navigate, snapshot, click, type, evaluate JS.
 * Spawns headless browser via Microsoft's official @playwright/mcp.
 */
export const playwrightServer = recommended.playwrightServer;

/**
 * MiniMax Token Plan MCP — search + understand_image.
 * This preset exposes only the read-only image understanding tool by default.
 * Requires MINIMAX_API_KEY and uvx on PATH.
 */
export const miniMaxVisionServer = recommended.miniMaxVisionServer;

/**
 * SSH Manager — remote SSH execution, file transfer, tunnels, health checks, and deployment ops.
 * Server credentials are intentionally NOT embedded here. Configure hosts via mcp-ssh-manager's
 * env/TOML config (for example SSH_SERVER_<NAME>_HOST, USER, KEYPATH/PASSWORD) or ssh-agent.
 */
export const sshManagerServer = (): MCPServerConfig => ({
  name: 'ssh',
  description:
    'Remote SSH management — execute commands, transfer files, tunnels, health checks (mcp-ssh-manager)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'mcp-ssh-manager@4.4.11'],
  env: {
    MCP_SSH_COMPACT_JSON: 'true',
    MCP_SSH_DEFAULT_TIMEOUT: '120000',
  },
  permission: 'confirm',
  requestTimeoutMs: 180_000,
});

// The project presets below launch through `wstack mcp serve <name>`: the
// separate `wstack-*-mcp` bins exist only in npm installs, never in the
// standalone binary, so a preset naming them could not start there.

/**
 * WrongStack Requirements Intake — list intake records and file + submit new
 * ones against the project's intake store (`wstack-requirement-intake-mcp`).
 * Project-scoped: resolves the project from the spawn cwd (`--project-root .`);
 * customize the arg for absolute paths. Tools are structured domain tools
 * (list/submit) with no file, shell, or network surface, so the permission
 * defaults to `auto`.
 */
export const requirementIntakeServer = (): MCPServerConfig => ({
  name: 'requirement-intake',
  description:
    'WrongStack Requirements Intake — list intake records and file new ones (project-scoped, --writable)',
  transport: 'stdio',
  command: 'wstack',
  args: ['mcp', 'serve', 'requirement-intake', '--project-root', '.', '--writable'],
  permission: 'auto',
});

/**
 * WrongStack Kanban — inspect and manage durable project work through the
 * project-scoped Kanban IPC owner (`wstack-kanban-mcp`). The preset exposes
 * the writable manage tier (create/update/transition tasks, splitting,
 * assignment) but never `--destructive` (delete/merge/transfer). Mutations
 * touch durable project board state, so the permission defaults to `confirm`.
 */
export const kanbanServer = (): MCPServerConfig => ({
  name: 'kanban',
  description:
    'WrongStack Kanban — inspect and manage project work boards (project-scoped, manage tier, no destructive ops)',
  transport: 'stdio',
  command: 'wstack',
  args: ['mcp', 'serve', 'kanban', '--project-root', '.', '--writable'],
  permission: 'confirm',
});

/**
 * WrongStack Mailbox — coordinate with project agents through the existing
 * project-scoped mailbox IPC owner (`wstack-mailbox-mcp`). The preset exposes
 * the writable tier (send, receipts, self-presence) but never `--admin`
 * (maintenance + credential operations).
 *
 * `--actor` is mandatory: the child CLI exits with code 2 without it. The
 * default `external-agent` identity should be customized per external agent
 * (it is the authoritative identity for sends, receipts, and registration).
 */
export const mailboxServer = (): MCPServerConfig => ({
  name: 'mailbox',
  description:
    'WrongStack Mailbox — read and send project agent mail (project-scoped, no admin/credentials)',
  transport: 'stdio',
  command: 'wstack',
  args: [
    'mcp',
    'serve',
    'mailbox',
    '--project-root',
    '.',
    '--actor',
    'external-agent',
    '--writable',
  ],
  permission: 'auto',
});

/**
 * WrongStack Codebase Index — symbol search and dependency graphs over the
 * project's codebase index (`wstack-codebase-index-mcp`). The preset exposes
 * `--writable` so `codebase_index` (incremental/full rebuild) is available;
 * index rebuilds are CPU/disk work with no semantic risk.
 */
export const codebaseIndexServer = (): MCPServerConfig => ({
  name: 'codebase-index',
  description:
    'WrongStack Codebase Index — symbol search and dependency graphs (project-scoped, --writable)',
  transport: 'stdio',
  command: 'wstack',
  args: ['mcp', 'serve', 'codebase-index', '--project-root', '.', '--writable'],
  permission: 'auto',
});

/**
 * Resolve one `mcpServers` entry into a startable config.
 *
 * The record key IS the server name, and the documented way to turn a preset
 * on is the bare `mcpServers: { github: { enabled: true } }` — no `name`, no
 * `transport`, no `command`. Every boot path and `mcp_control enable` must
 * therefore merge the preset under the entry and stamp the key as the name;
 * callers that read `cfg.name` or skipped the merge started a server with an
 * undefined name or no command at all.
 */
export function resolveMcpServerConfig(
  name: string,
  cfg: Partial<MCPServerConfig> | undefined,
): MCPServerConfig | undefined {
  const presets = allServers();
  const preset = Object.hasOwn(presets, name) ? presets[name] : undefined;
  if (!preset && !cfg?.transport) return undefined;
  // A preset's catalog `enabled: false` is not the user's choice — only the
  // entry's own flag decides whether the server runs.
  const { enabled: _presetEnabled, ...presetBase } = preset ?? ({} as MCPServerConfig);
  return { ...presetBase, ...cfg, name } as MCPServerConfig;
}

/** Everything bundled — full set of built-in servers. Useful for `wstack mcp add --all`. */
export const allServers = (): Record<string, MCPServerConfig> => ({
  filesystem: { ...filesystemServer(), enabled: false },
  github: { ...githubServer(), enabled: false },
  'github-official': { ...githubOfficialServer(), enabled: false },
  gitlab: { ...gitlabServer(), enabled: false },
  'gitlab-official': { ...gitlabOfficialServer(), enabled: false },
  postgres: { ...postgresServer(), enabled: false },
  sqlite: { ...sqliteServer(), enabled: false },
  git: { ...gitServer(), enabled: false },
  memory: { ...memoryServer(), enabled: false },
  'sequential-thinking': { ...sequentialThinkingServer(), enabled: false },
  puppeteer: { ...puppeteerServer(), enabled: false },
  context7: { ...context7Server(), enabled: false },
  fetch: { ...fetchServer(), enabled: false },
  'brave-search': { ...braveSearchServer(), enabled: false },
  'brave-search-official': { ...braveSearchOfficialServer(), enabled: false },
  docker: { ...dockerServer(), enabled: false },
  block: { ...blockServer(), enabled: false },
  everart: { ...everArtServer(), enabled: false },
  slack: { ...slackServer(), enabled: false },
  sentry: { ...sentryServer(), enabled: false },
  aws: { ...awsServer(), enabled: false },
  'google-maps': { ...googleMapsServer(), enabled: false },
  sentinel: { ...sentinelServer(), enabled: false },
  'zai-vision': { ...zaiVisionServer(), enabled: false },
  'zai-web-search': { ...zaiWebSearchServer(), enabled: false },
  'zai-web-reader': { ...zaiWebReaderServer(), enabled: false },
  'minimax-vision': { ...miniMaxVisionServer(), enabled: false },
  playwright: { ...playwrightServer(), enabled: false },
  ssh: { ...sshManagerServer(), enabled: false },
  kanban: { ...kanbanServer(), enabled: false },
  mailbox: { ...mailboxServer(), enabled: false },
  'codebase-index': { ...codebaseIndexServer(), enabled: false },
  'requirement-intake': { ...requirementIntakeServer(), enabled: false },
});
