import type { MCPServerConfig } from '@wrongstack/contracts/types/config';
import * as recommended from '@wrongstack/contracts/types/mcp-presets';
export type OfficialServer = Pick<
  MCPServerConfig,
  'name' | 'command' | 'args' | 'url' | 'env' | 'allowedTools' | 'bearerTokenEnv' | 'passthroughEnv'
> & { description: string; transport: string; requiresEnvVars?: string[]; badge?: string };
function entry(
  config: MCPServerConfig,
  display: Pick<OfficialServer, 'requiresEnvVars' | 'badge'>,
): OfficialServer {
  const {
    name,
    description,
    transport,
    args,
    url,
    command,
    env,
    allowedTools,
    bearerTokenEnv,
    passthroughEnv,
  } = config;
  return {
    name,
    description: description ?? name,
    transport,
    args,
    url,
    command,
    ...(env ? { env } : {}),
    allowedTools,
    bearerTokenEnv,
    passthroughEnv,
    ...display,
  };
}
/** Compatibility-only presets intentionally stay out of the recommended list. */
export const OFFICIAL_SERVERS: OfficialServer[] = [
  entry(recommended.filesystemServer(), {}),
  entry(recommended.githubOfficialServer(), {
    badge: 'Popular',
    requiresEnvVars: ['GITHUB_PERSONAL_ACCESS_TOKEN'],
  }),
  entry(recommended.gitlabOfficialServer(), { requiresEnvVars: ['GITLAB_MCP_TOKEN'] }),
  entry(recommended.context7Server(), { badge: 'New' }),
  entry(recommended.braveSearchOfficialServer(), { requiresEnvVars: ['BRAVE_API_KEY'] }),
  entry(recommended.awsServer(), {
    requiresEnvVars: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
  }),
  entry(recommended.playwrightServer(), { badge: 'Browser' }),
  entry(recommended.zaiVisionServer(), { badge: 'Vision', requiresEnvVars: ['Z_AI_API_KEY'] }),
  entry(recommended.zaiWebSearchServer(), { badge: 'Search', requiresEnvVars: ['Z_AI_API_KEY'] }),
  entry(recommended.zaiWebReaderServer(), { badge: 'Reader', requiresEnvVars: ['Z_AI_API_KEY'] }),
  entry(recommended.miniMaxVisionServer(), {
    badge: 'Vision',
    requiresEnvVars: ['MINIMAX_API_KEY'],
  }),
];
