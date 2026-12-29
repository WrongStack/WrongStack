/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.30',
  title: 'Offline memory recovery',
  summary:
    'If WrongMemory goes offline, you can keep working with local data after WrongStack checks it at startup.',
  socialDescription:
    'WrongStack 1.8.30 checks local data before recovering offline memory, keeps terminal sessions separate and reports provider quota resets more accurately.',
  cards: [
    {
      title: 'Keep working offline',
      body: 'WrongStack checks the local database before switching storage for your project. Your service data stays intact.',
      href: '/interfaces',
      linkLabel: 'Explore the interfaces',
    },
    {
      title: 'Start with a clean terminal',
      body: 'Reset your web terminal without seeing late output from the previous session.',
      href: '/interfaces',
      linkLabel: 'See the web UI',
    },
    {
      title: 'Track quota resets',
      body: 'Quota reports match models to the right family and show when the next window starts.',
      href: '/changelog',
      linkLabel: 'Read the changelog',
    },
  ],
} as const;
