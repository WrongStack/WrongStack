/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.39',
  title: 'A steadier TUI',
  summary:
    'The TUI settings list keeps one height with sections inline, cards and overlays fit narrow terminals, campus agents show their Kanban card, and checkpoint pruning no longer races a capture.',
  socialDescription:
    'WrongStack 1.7.39 brings a fixed-height /settings list, a TUI that fits narrow terminals, Kanban cards in the campus and safer checkpoint pruning.',
  cards: [
    {
      title: 'A steadier TUI',
      body: 'A fixed-height grouped /settings list, layouts that fit narrow terminals, and hints from the prompt to shortcuts and panels.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Fixes',
      body: 'Checkpoint pruning, session moves, tool claims, Kanban worker recovery and live config reload behave correctly.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
    {
      title: 'Security',
      body: 'Kanban checks patch paths against the files a patch really writes, and the HTTP client rejects malformed session ids.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
