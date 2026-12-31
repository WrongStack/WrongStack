/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.32',
  title: 'Look before you rewind',
  summary:
    'Preview a checkpoint, then restore files, the conversation or both. The terminal fits narrow windows.',
  socialDescription:
    'WrongStack 1.8.32 previews a rewind before it restores files or the conversation, fits narrow terminals and adds a guided learn mode.',
  cards: [
    {
      title: 'Preview a rewind',
      body: 'See what a checkpoint would change, then choose what to restore.',
      href: '/checkpoints',
      linkLabel: 'Read about checkpoints',
    },
    {
      title: 'Learn as you code',
      body: 'Learn mode gives you guided practice with hints and feedback.',
      href: '/modes',
      linkLabel: 'See the modes',
    },
    {
      title: 'Work in a narrow terminal',
      body: 'Panels, pickers and tool results stay readable at small widths.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
