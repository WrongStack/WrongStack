/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.0',
  title: 'Loom agent pipelines',
  summary:
    'Loom runs reusable pipelines of agent runs, checks, loops and approvals from a managed library, with triggers, a visual editor and a live run view.',
  socialDescription:
    'WrongStack 1.8.0 adds Loom: reusable agent pipelines with loops, checks, approvals, triggers and a visual editor, plus per-run skill folders and faster ACP agents.',
  cards: [
    {
      title: 'Loom pipelines',
      body: 'Chain agent runs, shell checks, routing, feedback loops and approvals. Start from 17 bundled pipelines or build your own in the visual editor.',
      href: '/loom',
      linkLabel: 'Explore Loom',
    },
    {
      title: 'Per-run skills and MCP',
      body: '--skills-dir and WRONGSTACK_SKILLS_DIRS add skill folders for one run, and --mcp-config can be repeated.',
      href: '/skills',
      linkLabel: 'See skills',
    },
    {
      title: 'Faster ACP agents',
      body: 'ACP model and mode options are cached in the background, non-standard agents work, and the TUI has an ACP settings picker.',
      href: '/acp',
      linkLabel: 'See ACP',
    },
  ],
} as const;
