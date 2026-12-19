/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.17',
  title: 'See what a session recorded',
  summary:
    'Check which local records refer to one session, even when Chronicle is offline. Save a specialist role for the next time your project needs it.',
  socialDescription:
    'WrongStack 1.8.17 lets you inspect session evidence offline without sharing conversation text and create project specialists you can reuse.',
  cards: [
    {
      title: 'Inspect a session offline',
      body: 'Run wstack chronicle evidence with the exact session ID for a read-only JSON report. Prompts and file paths stay out of the output.',
      href: '/changelog',
      linkLabel: 'Read 1.8.17 notes',
    },
    {
      title: 'Check what is linked',
      body: 'See which task and file records match your session. Daily provider totals stay separate, and missing records never count as zero usage.',
      href: '/changelog',
      linkLabel: 'Explore the report',
    },
    {
      title: 'Reuse a project specialist',
      body: 'With your confirmation, a leader can create a specialist role that stays available across project sessions.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
  ],
} as const;
