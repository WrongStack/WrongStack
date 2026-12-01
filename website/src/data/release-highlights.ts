/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.33',
  title: 'Memories reach a model only when they should.',
  summary:
    'One model-visibility rule now decides which SAGE memories reach a model, across recall, triage, the memory companion and the memory tools. Validity review shows each claim with its verdict and quoted evidence, and Kanban agent checks run in the project daemon reach the host System One judge.',
  socialDescription:
    'WrongStack 1.7.33: one rule for which memories reach a model, per-claim validity evidence, and Kanban agent checks that reach System One.',
  cards: [
    {
      title: 'One visibility rule',
      body: 'Records marked never, audience-scoped, owned by another session or failing validity stay out of model context. Operators still see them all.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Per-claim evidence',
      body: 'A validity review lists each claim with supported, not supported or unchecked, and the quoted file evidence.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Kanban System One',
      body: 'Agent criteria verified in the project daemon ask the host judge over the same socket; no answer leaves them skipped.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
