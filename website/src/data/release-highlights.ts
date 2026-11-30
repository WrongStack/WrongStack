/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.31',
  title: 'Decisions you can find and review.',
  summary:
    'The WebUI and Desktop now share one architecture decision register with numbers, filters and review in place. Reviewed decisions export to docs/adr and hand-written ADRs come back as proposals. Composers gain workflow tags, and the WebUI lists the session ACP agent\'s own slash commands.',
  socialDescription:
    'WrongStack 1.7.31: one architecture decision register for WebUI and Desktop, ADRs to and from docs/adr, workflow tags and ACP slash commands.',
  cards: [
    {
      title: 'One ADR register',
      body: 'Pending proposals first, status filters, search by #number, succession, compliance checks and a revision timeline, in the WebUI and Desktop alike.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'ADRs and docs/adr',
      body: 'Write reviewed decisions as Markdown with an index, and import hand-written ADR files as proposals that still need review.',
      href: '/tools',
      linkLabel: 'Browse the tools',
    },
    {
      title: 'Workflow tags and ACP commands',
      body: 'Tag suggestions in every composer, and the session agent\'s native slash commands in the WebUI without shadowing local ones.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
