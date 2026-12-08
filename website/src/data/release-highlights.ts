/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.4',
  title: 'HTML session exports, modern MCP & plugin updates',
  summary:
    'Export searchable HTML transcripts, fork conversations without changing the original, let slow MCP calls finish in the background, and check managed plugins for updates.',
  socialDescription:
    'WrongStack 1.8.4 adds interactive HTML session export, strict modern MCP, plugin updates, and a screen-reader mode.',
  cards: [
    {
      title: 'HTML session exports',
      body: 'Save a self-contained transcript with a searchable timeline and collapsible tool cards, then open it offline.',
      href: '/changelog',
      linkLabel: 'Read 1.8.4 notes',
    },
    {
      title: 'Modern MCP',
      body: 'Choose strict modern negotiation and set a per-server time limit before slow calls move into the background.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Plugin updates',
      body: 'Update managed plugins from the CLI and see what changed between the installed and newer versions.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
