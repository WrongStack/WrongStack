/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.35',
  title: 'Tribunal reviews in WebUI and Desktop',
  summary:
    'Run /tribunal in WebUI or Desktop to review a changeset with independent verification. WebUI does less work in hidden tabs, and HQ prevents duplicate console sends while a request is pending.',
  socialDescription:
    'WrongStack 1.7.35 brings Tribunal reviews to WebUI and Desktop, reduces background work in the browser, and fixes duplicate HQ console sends.',
  cards: [
    {
      title: 'Tribunal',
      body: 'Start a review from either chat composer. Each repository runs one review at a time, and another model checks the findings.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'WebUI background work',
      body: 'The browser writes to local storage less often and pauses background polling while the tab is hidden.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'HQ console',
      body: 'Repeating the send shortcut queues one request, and shortened tool output stays readable in full.',
      href: '/hq',
      linkLabel: 'See HQ',
    },
  ],
} as const;
