/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.29',
  title: 'Predictable agents, safer commands',
  summary:
    'You see which agent takes a task, specialists start when you name them, and commands refuse a flag without a value.',
  socialDescription:
    'WrongStack 1.8.29 shows which agent takes a task, refuses flags without a value, and removes only the runs you asked it to remove.',
  cards: [
    {
      title: 'Know who takes the task',
      body: 'Tasks without a role go to 20 permanent roles. Specialists start by name, with the skills they need.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Only what you asked for',
      body: 'Cleanup commands and access tokens refuse a flag without a value instead of guessing one.',
      href: '/security',
      linkLabel: 'Read about security',
    },
    {
      title: 'Goal plans that hold together',
      body: 'Dependencies between planned tasks stay correct, and nested Elixir projects are checked too.',
      href: '/goal',
      linkLabel: 'Read about goals',
    },
  ],
} as const;
