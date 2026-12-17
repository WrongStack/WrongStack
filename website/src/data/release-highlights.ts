/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.16',
  title: 'Let Agora drive, keep a record of every call',
  summary:
    'WrongStack can run as an Agora host that reports its own state and wakes on new mail. Turn on tool auditing to keep a tamper-evident record of every call, and use MCP presets pinned to known versions.',
  socialDescription:
    'WrongStack 1.8.16 runs as an Agora host, records tool calls to a tamper-evident audit log, pins MCP presets and reads SQLite files without writing them.',
  cards: [
    {
      title: 'Run under Agora',
      body: 'wstack --from-agora reports idle, working, blocked and done to Agora, and an unread-mail notice can start the next turn.',
      href: '/changelog',
      linkLabel: 'Read 1.8.16 notes',
    },
    {
      title: 'Audit every tool call',
      body: 'With session.toolAudit on, each call is added to a hash-chained log, and wstack audit lists any calls it is missing.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Trust your MCP servers',
      body: 'Bundled presets run pinned versions, and the recommended list offers GitHub, GitLab and Brave servers from the vendors themselves.',
      href: '/changelog',
      linkLabel: 'Compare releases',
    },
  ],
} as const;
