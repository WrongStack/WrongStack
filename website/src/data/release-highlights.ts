/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.13',
  title: 'Resume work without losing your place',
  summary:
    'Kanban keeps your board open after a reconnect. SDD remembers task dependencies, and finished workers leave the roster without losing their transcripts.',
  socialDescription:
    'WrongStack 1.8.13 refreshes OpenCode Go chat models, keeps Kanban boards open on reconnect and preserves SDD task dependencies on resume.',
  cards: [
    {
      title: 'Refresh OpenCode Go models',
      body: 'Discover new chat models and remove retired ones when the provider controls the catalog.',
      href: '/changelog',
      linkLabel: 'Read 1.8.13 notes',
    },
    {
      title: 'Continue a WrongForge turn',
      body: 'When the leader reaches its step limit, send a follow-up to continue from the partial result.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Keep task dependencies',
      body: 'Start a task plan in the wizard and resume it in the terminal with the same prerequisites.',
      href: '/changelog',
      linkLabel: 'Compare releases',
    },
  ],
} as const;
