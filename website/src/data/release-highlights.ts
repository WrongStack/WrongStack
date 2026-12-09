/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.6',
  title: 'Plugin updates in the WebUI and broader Desktop localization',
  summary:
    'Check for managed plugin updates and read changelogs in the WebUI. Desktop adds localized window and terminal controls, and this update also improves session export, ACP, MCP, and project service reliability.',
  socialDescription:
    'WrongStack 1.8.6 adds WebUI plugin updates and changelogs, expands Desktop localization, and improves session and runtime reliability.',
  cards: [
    {
      title: 'Managed plugin updates',
      body: 'Check for updates, review available versions, and read changelogs from WebUI Settings.',
      href: '/changelog',
      linkLabel: 'Read 1.8.6 notes',
    },
    {
      title: 'Desktop in nine languages',
      body: 'Use localized window controls, pane layout, plugin panels, and the terminal dock.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Session and runtime reliability',
      body: 'Export the selected session and keep project services connected while switching sessions or reconnecting.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
