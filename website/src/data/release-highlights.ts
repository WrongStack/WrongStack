/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.27',
  title: 'Safer sign-in, steady masking',
  summary:
    'The one-time code of a sign-in stays hidden, secrets are masked also on a busy computer, and more agents start on Windows.',
  socialDescription:
    'WrongStack 1.8.27 hides the one-time code when you sign in, keeps secrets masked on a busy computer, and starts more agents on Windows.',
  cards: [
    {
      title: 'Sign in without showing the code',
      body: 'The address you paste is hidden while you type, and its one-time code is exchanged only once.',
      href: '/providers',
      linkLabel: 'See the providers',
    },
    {
      title: 'Masking that holds under load',
      body: 'Secrets in a long conversation are masked also on a busy computer, and in the error message of a failed run.',
      href: '/security',
      linkLabel: 'Read about security',
    },
    {
      title: 'A code map for everyone',
      body: 'Tabs and layouts work with the keyboard and screen readers, and cards no longer overlap.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
