/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.23',
  title: 'Clearer defaults and session warnings',
  summary:
    'New profiles start with YOLO and automatic continuation off. The desktop guide explains each setting, and the CLI, TUI and WebUI warn when a session cannot be saved.',
  socialDescription:
    'WrongStack 1.8.23 starts new profiles with YOLO and automatic continuation off, warns when sessions cannot be saved and makes multiline input work across terminals.',
  cards: [
    {
      title: 'New profile defaults',
      body: 'YOLO and automatic continuation are off for new profiles. The desktop settings guide explains the options in plain language.',
      href: '/changelog',
      linkLabel: 'Read 1.8.23 notes',
    },
    {
      title: 'Session warnings',
      body: 'The CLI, TUI and WebUI tell you when WrongStack cannot save your session.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Multiline messages',
      body: 'End a line with a backslash and press Enter to keep typing, even when your terminal treats Shift+Enter as Enter.',
      href: '/changelog',
      linkLabel: 'Read about terminal input',
    },
  ],
} as const;
