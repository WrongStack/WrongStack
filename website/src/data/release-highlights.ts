/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.26',
  title: 'Stricter runs, honest health',
  summary:
    'Goals and SDD runs count only finished work, the tech stack view shows what was never checked, and more secrets are masked.',
  socialDescription:
    'WrongStack 1.8.26 makes Goals and SDD runs stricter about finished work, shows the health of your dependencies, and masks secrets in more places.',
  cards: [
    {
      title: 'Only finished work counts',
      body: 'A Goal phase with a blocked task or a task in review is not complete, and the work of a failed task is never merged.',
      href: '/goal',
      linkLabel: 'Read about goals',
    },
    {
      title: 'Spec runs in VibeUI',
      body: 'Follow the running and finished SDD runs of a project, and accept a task in review or send it back with a note.',
      href: '/sdd',
      linkLabel: 'Read about SDD',
    },
    {
      title: 'Dependency health',
      body: 'The WebUI shows which dependencies are affected, which were never checked and which your policy blocks.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
