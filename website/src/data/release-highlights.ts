/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.28',
  title: 'Better checks, fewer false alarms',
  summary:
    'Plugins check more of the installs your agent runs and block fewer valid commits, and Desktop shows a year of commits.',
  socialDescription:
    'WrongStack 1.8.28 checks more of the package installs your agent runs, blocks fewer valid commits, and shows a year of commits in Desktop.',
  cards: [
    {
      title: 'Install checks that see more',
      body: 'Package installs with pip options, or run through PowerShell, now meet the dependency, license and vulnerability checks.',
      href: '/security',
      linkLabel: 'Read about security',
    },
    {
      title: 'A year of commits',
      body: 'The project page in Desktop shows how many commits were made on each day of the past year.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Queued prompts in order',
      body: 'Prompts you add while the agent works run in the order you sent them, and one you remove does not start.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
