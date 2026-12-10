/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.7',
  title: 'Run Loom pipelines from chat',
  summary:
    'Review inputs, start runs, and answer Loom approvals without leaving your conversation. The terminal also joins configured Agora workspaces and makes full tool results easier to inspect.',
  socialDescription:
    'WrongStack 1.8.7 adds Loom run review and approvals in chat, Agora integration in the terminal, and transcript fixes.',
  cards: [
    {
      title: 'Loom in chat',
      body: 'Review pipeline inputs and answer pending approvals in WebUI, Desktop, and VibeUI.',
      href: '/changelog',
      linkLabel: 'Read 1.8.7 notes',
    },
    {
      title: 'Agora in the terminal',
      body: 'Join a configured Agora mesh from interactive or single-shot runs and use its shared-work workflow.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Terminal transcript',
      body: 'View and copy full tool results in the inspector. Live output redraws when you resize the terminal.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
