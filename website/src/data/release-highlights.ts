/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.15',
  title: 'Follow up on reviews when you choose',
  summary:
    'A Chimera review never starts work by itself. Use Follow up to send the report to the session it reviewed, and Desktop opens without waiting for its session host.',
  socialDescription:
    'WrongStack 1.8.15 makes every Chimera follow-up your decision, sends it only to the reviewed session and opens Desktop without waiting for the session host.',
  cards: [
    {
      title: 'Follow up on a review',
      body: 'One click sends the report to the reviewed session when it is open and idle. Each report is followed up once.',
      href: '/changelog',
      linkLabel: 'Read 1.8.15 notes',
    },
    {
      title: 'Keep correction workers separate',
      body: 'autoFix no longer selects a mode. Use cascadeOn to control the agents that act on verified findings.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Open Desktop sooner',
      body: 'The window appears while the session host starts, and commands wait until it is ready.',
      href: '/changelog',
      linkLabel: 'Compare releases',
    },
  ],
} as const;
