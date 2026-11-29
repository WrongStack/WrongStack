/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.28',
  title: 'Checks that tell the truth.',
  summary:
    'Kanban test verification no longer passes a failing or unloadable suite, diff readers stop mistaking content lines for file headers, a council veto survives a missed quorum and compaction keeps the whole verbatim tail it promises. ACP leaders learn the modes of nine more agents.',
  socialDescription:
    'WrongStack 1.7.28: Kanban test verification that cannot pass a failing suite, diff readers that see real changes, and mode lists for nine more ACP agents.',
  cards: [
    {
      title: 'Honest test verification',
      body: 'A Kanban card verifies only when no source reports a failure: per-test results, summary counts and a suite that failed to load all count.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
    {
      title: 'Diffs read correctly',
      body: 'A removed -- x or added ++ x line inside a hunk stays content, so auto-review, event totals and the evidence analyzer see the real change.',
      href: '/tools',
      linkLabel: 'Browse the tools',
    },
    {
      title: 'More ACP agents',
      body: 'Copilot, Kimi, Goose, Qwen Code, Antigravity, Factory Droid and more get mode lists with risk levels, and a saved choice the agent dropped shows as unavailable.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
  ],
} as const;
