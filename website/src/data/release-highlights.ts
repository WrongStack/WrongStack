/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.31',
  title: 'Upgrades you approve',
  summary:
    'Pick dependency upgrades from a tech stack scan. WrongStack asks, installs them and keeps your version ranges.',
  socialDescription:
    'WrongStack 1.8.31 applies the dependency upgrades you approve, keeps your version ranges and leaves major upgrades for you to decide.',
  cards: [
    {
      title: 'Apply upgrades with approval',
      body: 'Each upgrade asks first. Major versions stay out until you include them.',
      href: '/security',
      linkLabel: 'Read about security',
    },
    {
      title: 'Get the report in your chat',
      body: 'A finished tech stack analysis goes to the conversation that started it.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Keep what you taught it',
      body: 'Memory feedback is saved as a whole or refused, and open challenges stay open.',
      href: '/memory',
      linkLabel: 'Read about memory',
    },
  ],
} as const;
