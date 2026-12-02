/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.37',
  title: 'Kiro accounts in WrongStack',
  summary:
    'Connect a Kiro account and choose its models. WrongStack keeps credentials separate by account, and HQ can renew Kiro credentials for enrolled devices.',
  socialDescription:
    'WrongStack 1.7.37 adds account-bound Kiro support and fixes HQ credential renewal and Desktop session engine port reporting.',
  cards: [
    {
      title: 'Kiro accounts',
      body: 'Sign in with the Kiro account you want to use, then choose its models in the picker.',
      href: '/providers',
      linkLabel: 'See providers',
    },
    {
      title: 'HQ Vault renewal',
      body: 'HQ renews Kiro credentials for enrolled devices and keeps the stored sign-in method when a renewal returns an unsupported value.',
      href: '/hq',
      linkLabel: 'See HQ',
    },
    {
      title: 'Desktop port reporting',
      body: 'The Desktop session engine reports the port it actually bound.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
