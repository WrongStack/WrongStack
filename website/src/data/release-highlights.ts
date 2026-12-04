/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.38',
  title: 'The campus becomes a control room',
  summary:
    'The office campus now shows what your agents are doing: an activity feed with failures first, station panels for providers, memory, tools, Kanban, files and GitHub, and an inspector for each agent.',
  socialDescription:
    'WrongStack 1.7.38 turns the office campus into a control room and fixes ACP terminal timeouts, Kiro refreshes and secret scrubbing.',
  cards: [
    {
      title: 'Campus control room',
      body: 'Follow tool calls, model traffic and mail in one feed, open project panels in place, and inspect any agent.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Fixes',
      body: 'ACP terminal waits, Kiro credential refreshes, non-UTF-8 pages, mailbox addressing and Kanban late reports behave correctly.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
    {
      title: 'Security',
      body: 'API-key headers are scrubbed from text, ACP terminal ids are checked, and the TUI removes Trojan Source characters.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
