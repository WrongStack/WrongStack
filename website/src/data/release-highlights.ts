/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.34',
  title: 'Runs that listen and hold',
  summary:
    'A running agent reads your notes before it ends, and a live SDD run cannot be started twice or cleaned up.',
  socialDescription:
    'WrongStack 1.8.34 delivers your notes to a running agent, protects live SDD runs and tightens checks on sensitive files and HQ.',
  cards: [
    {
      title: 'Protected SDD runs',
      body: 'A live run stays live, and your review decisions reach it.',
      href: '/sdd',
      linkLabel: 'Read about SDD',
    },
    {
      title: 'Stricter access checks',
      body: 'More command forms that read sensitive files are recognized.',
      href: '/security',
      linkLabel: 'See how trust works',
    },
    {
      title: 'Notes that arrive',
      body: 'The agent reads a by-the-way note before the run ends.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
