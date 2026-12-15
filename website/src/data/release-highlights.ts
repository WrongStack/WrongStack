/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.14',
  title: 'Run proven workflows from chat',
  summary:
    'Ask your agent to find a Loom workflow, review the plan and start it when you agree. Goal runs keep their limits when you resume, and worktree merges are checked before they reach your branch.',
  socialDescription:
    'WrongStack 1.8.14 lets your agent run Loom workflows and change settings from chat, keeps Goal limits on resume and checks worktree merges first.',
  cards: [
    {
      title: 'Ask for a workflow',
      body: 'The agent finds a Loom workflow, explains its steps and waits for your confirmation before it starts.',
      href: '/changelog',
      linkLabel: 'Read 1.8.14 notes',
    },
    {
      title: 'Change settings in chat',
      body: 'Preview a settings change as a diff, then confirm it. The settings tools do not expose credentials.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Resume within your limits',
      body: 'Goal runs carry task, time, token and cost usage across restarts, even in a different host.',
      href: '/changelog',
      linkLabel: 'Compare releases',
    },
  ],
} as const;
