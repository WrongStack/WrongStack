/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.19',
  title: 'Your project data, next to your code',
  summary:
    'Project databases now live in the project itself. Keep memories and boards in step across your machines when you choose to, and answer prompts from Agora.',
  socialDescription:
    'WrongStack 1.8.19 keeps project data inside the project, adds opt-in encrypted sync between machines and lets Agora answer TUI prompts.',
  cards: [
    {
      title: 'Data inside the project',
      body: 'On the first start, project databases move to .wrongstack/state/. The originals stay in home so you can roll back.',
      href: '/changelog',
      linkLabel: 'Read 1.8.19 notes',
    },
    {
      title: 'Sync when you opt in',
      body: 'Share SAGE memories and project boards between machines through a private repository. Packets are encrypted and conflicts wait for your review.',
      href: '/changelog',
      linkLabel: 'Explore project sync',
    },
    {
      title: 'Answer from Agora',
      body: 'Approve tool calls and answer questions from Agora. The first answer wins, and the terminal stays usable if the connection drops.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
  ],
} as const;
