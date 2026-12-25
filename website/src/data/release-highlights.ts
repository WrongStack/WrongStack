/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.25',
  title: 'Finished work you can trust',
  summary:
    'SDD tasks and Goals count as done only on real evidence. You review a finished Goal and merge it or publish it, and messages survive a lost connection.',
  socialDescription:
    'WrongStack 1.8.25 checks finished work against the real files and tests, lets you review, merge or publish a finished Goal, and keeps your messages when a connection drops.',
  cards: [
    {
      title: 'Checked, not claimed',
      body: 'Reviewers read the files a task really changed, and the final check of a Goal runs your tests. Unclear results wait for you.',
      href: '/sdd',
      linkLabel: 'Read about SDD',
    },
    {
      title: 'Take over a finished Goal',
      body: 'Review and merge it in the terminal, the WebUI or Desktop, or publish it as a pull request with /goal pr.',
      href: '/goal',
      linkLabel: 'Read about goals',
    },
    {
      title: 'Messages that arrive',
      body: 'After sleep or a network change, WebUI and VibeUI reconnect and send your last message again, once.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
