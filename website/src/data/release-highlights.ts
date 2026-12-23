/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.22',
  title: 'Every project opens, with its own settings',
  summary:
    'Projects and worktrees that stopped with an identity mismatch start again. Opening another project from the terminal gives it its own settings, permissions and memory.',
  socialDescription:
    'WrongStack 1.8.22 starts projects that stopped with an identity mismatch, opens another project cleanly from the terminal and makes saved settings apply.',
  cards: [
    {
      title: 'Projects start again',
      body: 'A second worktree, a removed project.json or a rekey no longer stops the start. Worktrees share the ID of the main checkout.',
      href: '/changelog',
      linkLabel: 'Read 1.8.22 notes',
    },
    {
      title: 'A clean project switch',
      body: 'Use /project in the TUI. The other project opens in the same terminal with its own permission rules, hooks, memory and skills.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Settings that apply',
      body: 'Saved settings that did nothing now work, and settings that nothing read are gone. Old config files keep loading.',
      href: '/changelog',
      linkLabel: 'Explore the settings',
    },
  ],
} as const;
