/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.33',
  title: 'Rewind without surprises',
  summary:
    'Rewind never writes redacted text over your files, and a project config cannot drop your protected settings.',
  socialDescription:
    'WrongStack 1.8.33 keeps redacted text out of rewound files, protects your settings from project configs and makes HQ sign-in safer.',
  cards: [
    {
      title: 'Rewind protects your files',
      body: 'A file whose saved copy held a secret is reported, not overwritten.',
      href: '/checkpoints',
      linkLabel: 'Read about checkpoints',
    },
    {
      title: 'Settings that stay yours',
      body: 'A project config cannot remove the settings you protected.',
      href: '/security',
      linkLabel: 'See how trust works',
    },
    {
      title: 'A more precise editor',
      body: 'The desktop editor handles empty lines, file ends and emoji correctly.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
