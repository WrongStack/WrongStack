/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.30',
  title: 'A Desktop that reads at a glance.',
  summary:
    'Desktop now runs on one shared Radix UI component layer. A turn\'s tool calls read as a colour-coded timeline with grouped look-ups and inline errors, the session panel gains tabs for tools, calls, files and context, and an ACP agent\'s calls count as the tool they match.',
  socialDescription:
    'WrongStack 1.7.30: a Desktop built on Radix UI, tool calls that read as a timeline and ACP tool counts by the tool each call matches.',
  cards: [
    {
      title: 'Radix UI in Desktop',
      body: 'Buttons, menus, dialogs, tabs, selects and fields share one accessible component layer and one set of design tokens across the app.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Tool calls as a timeline',
      body: 'Steps take their tool family\'s colour, consecutive reads fold into one line, and a failed command shows its error without opening it.',
      href: '/interfaces',
      linkLabel: 'See the Desktop',
    },
    {
      title: 'Honest ACP tool counts',
      body: 'An ACP agent\'s calls count as the WrongStack tool they match, so statistics list tools instead of one entry per file name or command.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
