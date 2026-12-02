/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.36',
  title: 'Your agent office, in 3D',
  summary:
    'The new Campus tab shows every live session as a team building: agents work at their desks, take breaks in the cafeteria or garden, and send mail that flies between desks. The topology map stops stacking cards and draws mail between agents.',
  socialDescription:
    'WrongStack 1.7.36 adds a 3D campus view of the agent office, a cleaner topology map, and fixes for HQ, Tribunal and the codebase index.',
  cards: [
    {
      title: 'Campus',
      body: 'Sessions become buildings, models become server racks, and agents walk between desks, the cafeteria and the garden as their status changes.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Clearer topology',
      body: 'Agent cards no longer overlap, each session counts only its own unread mail, and mail between agents is drawn as arcs.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Fixes',
      body: 'HQ sockets stay closed when stopped, the codebase index breaker follows its probe, and WebUI rejects non-web origins.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
