/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.2',
  title: 'wstack up & Desktop updates',
  summary:
    'WrongStack 1.8.2 starts HQ and the WebUI workspace with wstack up, keeps Desktop current from wstack update with installers that run on macOS and Linux, and resets ACP sessions with the conversation.',
  socialDescription:
    'WrongStack 1.8.2 adds wstack up, Desktop updates from wstack update, installers that run on macOS and Linux, signed Linux in-app updates, and ACP sessions that reset with the conversation.',
  cards: [
    {
      title: 'wstack up',
      body: 'One command starts the HQ control plane and the WebUI workspace, rolls back on a failed bind and stops both on Ctrl+C; wstack up status probes them.',
      href: '/changelog',
      linkLabel: 'Read 1.8.2 notes',
    },
    {
      title: 'Desktop updates',
      body: 'wstack update also updates an installed Desktop, the installer runs itself on macOS and Linux, and Linux .deb/.rpm installs get signed in-app updates.',
      href: '/desktop',
      linkLabel: 'Get Desktop',
    },
    {
      title: 'Steadier sessions',
      body: 'Clearing a conversation starts a fresh ACP session, truncation keeps emoji whole, and Windows Store aliases resolve on PATH.',
      href: '/acp',
      linkLabel: 'Explore ACP',
    },
  ],
} as const;
