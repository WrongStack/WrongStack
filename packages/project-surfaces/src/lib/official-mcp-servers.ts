export interface OfficialServer {
  name: string;
  description: string;
  transport: string;
  command?: string;
  args?: string[];
  url?: string;
  env?: Record<string, string>;
  bearerTokenEnv?: string;
  allowedTools?: string[];
  requiresEnvVars?: string[];
  badge?: string;
}

/**
 * Curated list of official/recommended MCP servers available to WrongStack users.
 * Displayed in the "Recommended" tab of the WebUI's MCP settings and in the desktop app's
 * "Add MCP connection" dialog.
 *
 * Each entry includes everything needed to add the server — the user can
 * click "Add" and the config is pre-filled. Servers marked `enabled: false`
 * are off by default; the user explicitly enables them.
 *
 * Env var requirements are listed in `requiresEnvVars` for display purposes;
 * the actual credential handling is server-side.
 *
 * Only maintained servers belong here. Presets that run a package npm marks
 * archived or no longer supported (ADR-005) stay addable with `wstack mcp add`
 * but are not recommended; their first-party successors are listed instead.
 */
export const OFFICIAL_SERVERS: OfficialServer[] = [
  {
    name: 'filesystem',
    description: 'Read, write, and navigate the local filesystem. Good for exploring projects.',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem@2.4.3', '.'],
  },
  {
    name: 'github-official',
    description: "GitHub's own hosted server — issues, PRs, repos, and search.",
    transport: 'streamable-http',
    url: 'https://api.githubcopilot.com/mcp/',
    bearerTokenEnv: 'GITHUB_PERSONAL_ACCESS_TOKEN',
    requiresEnvVars: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
    badge: 'Popular',
  },
  {
    name: 'gitlab-official',
    description:
      "GitLab's own server — issues, merge requests, pipelines. Needs a fine-grained token and MCP access allowed for the group.",
    transport: 'streamable-http',
    url: 'https://gitlab.com/api/v4/mcp',
    bearerTokenEnv: 'GITLAB_MCP_TOKEN',
    requiresEnvVars: ['GITLAB_MCP_TOKEN'],
  },
  {
    name: 'context7',
    description: 'Codebase-aware documentation and Q&A grounded in your actual library versions.',
    transport: 'streamable-http',
    url: 'https://mcp.context7.com/mcp',
    badge: 'New',
  },
  {
    name: 'brave-search-official',
    description: "Brave's own server — web, news, image, video, and local search.",
    transport: 'stdio',
    command: 'npx',
    args: ['-y', '@brave/brave-search-mcp-server@2.2.0', '--transport', 'stdio'],
    requiresEnvVars: ['BRAVE_API_KEY'],
  },
  {
    name: 'aws',
    description: 'AWS — EC2, S3, Lambda, IAM, CloudFormation, CloudWatch (yawlabs/aws-mcp).',
    transport: 'stdio',
    command: 'npx',
    // Same package and pin as the core `aws` preset. `@modelcontextprotocol/server-aws`
    // does not exist on npm; tests/components/official-servers-sync.test.ts
    // keeps every entry here identical to what core would launch.
    args: ['-y', '@yawlabs/aws-mcp@2.7.7'],
    requiresEnvVars: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
  },
  {
    name: 'playwright',
    description:
      'Browser automation — navigate, click, type, screenshot, evaluate JS (headless Chromium).',
    transport: 'stdio',
    command: 'npx',
    // Pinned like the core preset (security-check 2026-09-17, DEP-NOTE-001).
    // `@modelcontextprotocol/server-playwright` does not exist on npm.
    args: ['-y', '@playwright/mcp@0.0.81'],
    badge: 'Browser',
  },
  {
    name: 'zai-vision',
    description: 'Image analysis, screenshot understanding, and diagram interpretation.',
    transport: 'stdio',
    command: 'npx',
    // Pinned, not `@latest` (security-check 2026-09-17, DEP-NOTE-001): npx
    // resolves this at every server start, so a floating tag runs whatever was
    // published most recently — outside pnpm-lock.yaml and outside the
    // `minimumReleaseAge: 1440` cooldown. Keep in step with the same preset in
    // packages/core/src/infrastructure/mcp-servers.ts.
    args: ['-y', '@z_ai/mcp-server@0.1.5'],
    env: { Z_AI_MODE: 'ZAI' },
    requiresEnvVars: ['Z_AI_API_KEY'],
    allowedTools: [
      'ui_to_artifact',
      'image_analysis',
      'video_analysis',
      'extract_text_from_screenshot',
      'diagnose_error_screenshot',
      'understand_technical_diagram',
      'analyze_data_visualization',
      'ui_diff_check',
    ],
    badge: 'Vision',
  },
  {
    name: 'zai-web-search',
    description: 'Current web search through the official Z.AI Coding Plan MCP service.',
    transport: 'streamable-http',
    url: 'https://api.z.ai/api/mcp/web_search_prime/mcp',
    bearerTokenEnv: 'Z_AI_API_KEY',
    requiresEnvVars: ['Z_AI_API_KEY'],
    allowedTools: ['webSearchPrime'],
    badge: 'Search',
  },
  {
    name: 'zai-web-reader',
    description: 'Webpage content and metadata through the official Z.AI Coding Plan MCP service.',
    transport: 'streamable-http',
    url: 'https://api.z.ai/api/mcp/web_reader/mcp',
    bearerTokenEnv: 'Z_AI_API_KEY',
    requiresEnvVars: ['Z_AI_API_KEY'],
    allowedTools: ['webReader'],
    badge: 'Reader',
  },
  {
    name: 'minimax-vision',
    description: 'MiniMax image understanding via understand_image (read-only, safe for auto-run).',
    transport: 'stdio',
    command: 'uvx',
    // Pinned like the core preset (ADR-005); uvx resolves it at every start.
    args: ['minimax-coding-plan-mcp@0.0.5', '-y'],
    env: {
      MINIMAX_MCP_BASE_PATH: './.wrongstack/minimax-output',
      MINIMAX_API_HOST: 'https://api.minimax.io',
      MINIMAX_API_RESOURCE_MODE: 'url',
    },
    requiresEnvVars: ['MINIMAX_API_KEY'],
    allowedTools: ['understand_image'],
    badge: 'Vision',
  },
];
