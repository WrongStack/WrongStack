/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.8',
  title: 'Run and follow Loom pipelines',
  summary:
    'Choose a pipeline from the Loom menu, then follow its live progress and final output in Results. Local models can take an output cap, and this update fixes Fleet cost totals and Loom expressions.',
  socialDescription:
    'WrongStack 1.8.8 adds Loom Run and Results views, an output cap for local models, and fixes for Loom and Fleet.',
  cards: [
    {
      title: 'Loom Run and Results',
      body: 'Start a saved pipeline from the Loom menu and see its progress, final output, and past runs.',
      href: '/changelog',
      linkLabel: 'Read 1.8.8 notes',
    },
    {
      title: 'Loom review in a dialog',
      body: 'Review a /loom run in a dialog and see a conversation’s runs and approvals under Loom activity.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Local output cap',
      body: 'Limit how many tokens one response from a local model can produce with wstack auth local --max-output.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
