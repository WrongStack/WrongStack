/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.18',
  title: 'Follow MCP calls as they run',
  summary:
    'Watch server progress in the terminal or WebUI. Refresh tools without interrupting a connected server, and see which tools the model can use.',
  socialDescription:
    'WrongStack 1.8.18 shows MCP progress and logs, refreshes tools without restarting connected servers and accepts image paths in TUI prompts.',
  cards: [
    {
      title: 'Track server activity',
      body: 'Follow progress and logs during long calls. Get a warning when retries run out and a notice when the server reconnects.',
      href: '/changelog',
      linkLabel: 'Read 1.8.18 notes',
    },
    {
      title: 'Refresh tools in place',
      body: 'Discover new tools without restarting a connected server. If a listing fails, the last complete catalog stays available.',
      href: '/changelog',
      linkLabel: 'Explore MCP updates',
    },
    {
      title: 'Attach images by path',
      body: 'Paste a local image path into a TUI prompt. Put quotes around paths that contain spaces.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
  ],
} as const;
