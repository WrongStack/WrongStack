/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.9',
  title: 'Resume where you left off',
  summary:
    'Resumed conversations keep their model, worker settings, and earlier workers, and worker messages stay out of the leader. Desktop stops its engines cleanly after you close it, and new ChatGPT models appear sooner.',
  socialDescription:
    'WrongStack 1.8.9 makes resumed conversations keep their model and workers, stops Desktop engines on close, and lists new ChatGPT models sooner.',
  cards: [
    {
      title: 'Reliable resume',
      body: 'Model choice, worker settings, earlier workers, and unfinished delegations survive when a long conversation is resumed.',
      href: '/changelog',
      linkLabel: 'Read 1.8.9 notes',
    },
    {
      title: 'Clean Desktop shutdown',
      body: 'After the last Desktop window closes, its engines save their work and stop. Terminal sessions stay available.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'New ChatGPT models sooner',
      body: 'The curated model list can raise the Codex client version, and gpt-6.3-astra is listed for ChatGPT accounts.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
