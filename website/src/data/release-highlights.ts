/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.29',
  title: 'Numbers that match the agent.',
  summary:
    'Agents that manage their own context now show the window they report in every surface, and a reply for another session no longer overwrites it. Thin keyword matches reach the classifier, which sees the whole catalog and what sets similar roles apart, and fleet roles name only tools that exist.',
  socialDescription:
    'WrongStack 1.7.29: agent-owned context shown as the agent reports it, sharper specialist picks and fleet roles that name only real tools.',
  cards: [
    {
      title: 'Agent-owned context',
      body: 'When an ACP agent keeps its own prompt and tools, /context, the TUI, WebUI, VibeUI and Desktop show its reported window instead of an estimate.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Sharper specialist picks',
      body: 'One or two loose keywords no longer lock in a role; the classifier sees every specialist and the line that sets each apart from its siblings.',
      href: '/tools',
      linkLabel: 'Browse the tools',
    },
    {
      title: 'Proof-driven fixes',
      body: 'Line counts, the ReDoS guard, Git conflict requests, bench aborts, file locks and Telegram rate limits, each fixed with a regression test.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
