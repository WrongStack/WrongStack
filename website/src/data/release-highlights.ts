/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.24',
  title: 'Longer runs, fewer false failures',
  summary:
    'Codex runs are no longer cut off while the model thinks, open questions wait for your answer, and file tools keep working on a busy disk.',
  socialDescription:
    'WrongStack 1.8.24 keeps long Codex runs going, starts GitHub automation only for people with repository access and shows open questions again after a reload.',
  cards: [
    {
      title: 'Runs that keep going',
      body: 'Codex may think for four minutes without sending data. Questions wait for you, also after a page reload.',
      href: '/changelog',
      linkLabel: 'Read 1.8.24 notes',
    },
    {
      title: 'Safer GitHub automation',
      body: 'Only owners, organization members and collaborators start runs. You can still accept events from everyone.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Goals you can trust',
      body: 'A phase with failed tasks never counts as complete, and goals that merge at the same moment wait for each other.',
      href: '/changelog',
      linkLabel: 'Read about goals',
    },
  ],
} as const;
