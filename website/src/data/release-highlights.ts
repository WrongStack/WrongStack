/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.12',
  title: 'A maintenance update',
  summary:
    'The CLI, Desktop and WebUI schemas now report version 1.8.12. If you use 1.8.11, your commands and settings stay the same.',
  socialDescription:
    'WrongStack 1.8.12 updates version information across the CLI, Desktop and WebUI schemas. Your configuration and API clients work as before.',
  cards: [
    {
      title: 'Update the CLI',
      body: 'Run wstack update, then use wstack version to check which release is installed.',
      href: '/changelog',
      linkLabel: 'Read 1.8.12 notes',
    },
    {
      title: 'Keep your settings',
      body: 'Upgrading from 1.8.11 requires no edits to your project or profile configuration.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Use existing clients',
      body: 'Only the version changed in the WebUI schemas. HTTP requests and WebSocket messages keep the same formats.',
      href: '/changelog',
      linkLabel: 'Compare releases',
    },
  ],
} as const;
