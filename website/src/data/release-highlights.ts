/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.11',
  title: 'Safer Desktop confirmations',
  summary:
    'Desktop asks again before running a destructive command in another session or project. WebUI keeps unsaved tabs in focus, and session-only MCP servers preserve tool visibility across restarts.',
  socialDescription:
    'WrongStack 1.8.11 ties Desktop confirmations to each session and project, keeps unsaved WebUI tabs in focus and preserves tool visibility on MCP restarts.',
  cards: [
    {
      title: 'Confirm in the right project',
      body: 'Confirming a destructive command in one session no longer authorizes it in another session or project.',
      href: '/changelog',
      linkLabel: 'Read 1.8.11 notes',
    },
    {
      title: 'Keep your place in WebUI',
      body: 'If a file fails to load, its tab stays active when you have unsaved edits.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Restart session-only servers',
      body: 'Stop, start or restart an MCP server added with --mcp-config without changing which tools are visible.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
