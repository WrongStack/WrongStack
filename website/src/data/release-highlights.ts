/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.34',
  title: 'A reviewer that has to convince a second model.',
  summary:
    '/tribunal reviews a changeset against a read-only export of the head tree, and a verifier on another model must confirm each claim before it is listed. Desktop tabs each keep the system prompt they were opened with, and ToolFlow shows tools as one-line TypeScript signatures.',
  socialDescription:
    'WrongStack 1.7.34: Tribunal reviews whose findings a second model must confirm, a system prompt per Desktop tab, and compact ToolFlow signatures.',
  cards: [
    {
      title: 'Tribunal',
      body: 'Every claim names a concrete failure; a verifier that never sees the reviewer reasoning rules it confirmed, plausible or refuted.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Prompt per tab',
      body: 'Pick Lite, Standard, Pro, Scout or Quick when opening a Desktop session. Other tabs and the CLI keep their own.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Compact ToolFlow',
      body: 'tool_search returns a one-line TypeScript signature per tool, and scripts written in TypeScript run after their types are stripped.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
