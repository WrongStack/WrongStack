/** Browser-safe launch definitions shared by the runtime and recommendation pickers. */
import type { MCPServerConfig } from './config/mcp-features.js';

export const filesystemServer = (): MCPServerConfig => ({
  name: 'filesystem',
  description: 'Read, write, and navigate the local filesystem (read-heavy tools)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-filesystem@2.4.3', '.'],
  permission: 'confirm',
});

export const githubOfficialServer = (): MCPServerConfig => ({
  name: 'github-official',
  description:
    "GitHub's own MCP server — issues, PRs, repos, search (hosted by GitHub, requires GITHUB_PERSONAL_ACCESS_TOKEN)",
  transport: 'streamable-http',
  url: 'https://api.githubcopilot.com/mcp/',
  bearerTokenEnv: 'GITHUB_PERSONAL_ACCESS_TOKEN',
  permission: 'confirm',
});

export const gitlabOfficialServer = (): MCPServerConfig => ({
  name: 'gitlab-official',
  description:
    "GitLab's own MCP server — issues, merge requests, pipelines (gitlab.com; requires GITLAB_MCP_TOKEN, a fine-grained token)",
  transport: 'streamable-http',
  url: 'https://gitlab.com/api/v4/mcp',
  bearerTokenEnv: 'GITLAB_MCP_TOKEN',
  permission: 'confirm',
});

export const context7Server = (): MCPServerConfig => ({
  name: 'context7',
  description: 'Codebase-aware documentation and Q&A (context7.ai)',
  transport: 'streamable-http',
  url: 'https://mcp.context7.com/mcp',
  permission: 'confirm',
});

export const braveSearchOfficialServer = (): MCPServerConfig => ({
  name: 'brave-search-official',
  description:
    "Brave's own MCP server — web, news, image, video and local search (requires BRAVE_API_KEY)",
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@brave/brave-search-mcp-server@2.2.0', '--transport', 'stdio'],
  passthroughEnv: ['BRAVE_API_KEY'],
  permission: 'confirm',
});

export const awsServer = (): MCPServerConfig => ({
  name: 'aws',
  description: 'AWS — EC2, S3, Lambda, IAM, CloudFormation, CloudWatch (yawlabs/aws-mcp)',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', '@yawlabs/aws-mcp@2.7.7'],
  passthroughEnv: [
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'AWS_REGION',
    'AWS_SESSION_TOKEN',
    'AWS_PROFILE',
  ],
  permission: 'confirm',
});

export const playwrightServer = (): MCPServerConfig => ({
  name: 'playwright',
  description:
    'Browser automation — navigate, snapshot, click, type, evaluate JS (Microsoft Playwright)',
  transport: 'stdio',
  command: 'npx',
  // Pinned, not `@latest` (security-check 2026-09-17, DEP-NOTE-001): `npx`
  // resolves this at every server start, so a floating tag runs whatever was
  // published most recently — outside `pnpm-lock.yaml` and outside the
  // `minimumReleaseAge: 1440` cooldown that SECURITY.md calls the strongest
  // defence against a compromised-maintainer publish. Bumping this is a
  // deliberate review event, exactly like an `allowBuilds` entry.
  args: ['-y', '@playwright/mcp@0.0.81'],
  permission: 'confirm',
});

export const zaiVisionServer = (): MCPServerConfig => ({
  name: 'zai-vision',
  description: 'Z.AI Vision MCP — image analysis and screenshot understanding',
  transport: 'stdio',
  command: 'npx',
  // Pinned rather than floating — see the note on `playwrightServer`.
  args: ['-y', '@z_ai/mcp-server@0.1.5'],
  env: { Z_AI_MODE: 'ZAI' },
  passthroughEnv: ['Z_AI_API_KEY'],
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
  permission: 'auto',
});

export const zaiWebSearchServer = (): MCPServerConfig => ({
  name: 'zai-web-search',
  description: 'Z.AI Coding Plan Web Search — current web results via webSearchPrime',
  transport: 'streamable-http',
  url: 'https://api.z.ai/api/mcp/web_search_prime/mcp',
  bearerTokenEnv: 'Z_AI_API_KEY',
  allowedTools: ['webSearchPrime'],
  permission: 'confirm',
});

export const zaiWebReaderServer = (): MCPServerConfig => ({
  name: 'zai-web-reader',
  description: 'Z.AI Coding Plan Web Reader — webpage content and metadata extraction',
  transport: 'streamable-http',
  url: 'https://api.z.ai/api/mcp/web_reader/mcp',
  bearerTokenEnv: 'Z_AI_API_KEY',
  allowedTools: ['webReader'],
  permission: 'confirm',
});

export const miniMaxVisionServer = (): MCPServerConfig => ({
  name: 'minimax-vision',
  description: 'MiniMax MCP — image understanding via understand_image',
  transport: 'stdio',
  command: 'uvx',
  args: ['minimax-coding-plan-mcp@0.0.5', '-y'],
  env: {
    MINIMAX_MCP_BASE_PATH: './.wrongstack/minimax-output',
    MINIMAX_API_HOST: 'https://api.minimax.io',
    MINIMAX_API_RESOURCE_MODE: 'url',
  },
  passthroughEnv: ['MINIMAX_API_KEY'],
  allowedTools: ['understand_image'],
  permission: 'auto',
});
