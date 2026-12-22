/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.21',
  title: 'Pick up any session where you left it',
  summary:
    'Resume a session by its id in the terminal, also the one you just left with /new. Turning YOLO off now holds on every surface, and there is a theme for light terminals.',
  socialDescription:
    'WrongStack 1.8.21 resumes TUI sessions by id, makes YOLO off hold in every browser tab and adds a light terminal theme.',
  cards: [
    {
      title: 'Resume by id',
      body: 'Type /resume and a session id in the TUI. The date folder is optional, and the session you left with /new is free to resume.',
      href: '/changelog',
      linkLabel: 'Read 1.8.21 notes',
    },
    {
      title: 'YOLO off means off',
      body: 'Turn it off with a flag, the config or the launch question, and WebUI and Desktop tabs ask before they run tools.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'A calmer terminal',
      body: 'Try /theme github-light on a light background. Colors no longer change by themselves, and a full disk does not end your turn.',
      href: '/changelog',
      linkLabel: 'Explore terminal changes',
    },
  ],
} as const;
