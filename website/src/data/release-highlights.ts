/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.27',
  title: 'Fewer tools to choose from, and only your own work.',
  summary:
    'One codebase-calls tool replaces the incoming/outgoing pair and overlapping tools name what to use instead. ACP agents\' tool calls show as the WrongStack tools they match, and plugins that react to file changes act only on this session\'s work.',
  socialDescription:
    'WrongStack 1.7.27: one codebase-calls tool, ACP tool calls shown as WrongStack tools and plugins that act only on this session\'s work.',
  cards: [
    {
      title: 'One call-graph tool',
      body: 'codebase-calls answers who calls a symbol and what it calls in one tool, and tools that overlap tell the model which cheaper or more precise tool to use instead.',
      href: '/tools',
      linkLabel: 'Browse the tools',
    },
    {
      title: 'ACP calls in WrongStack\'s shape',
      body: 'Reads, edits and commands from Claude or Codex over ACP show as the matching WrongStack tools, with project-relative paths, diffs and clean output.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Only this session\'s work',
      body: 'auto-review, specialists and the dependency watcher leave a peer session\'s changes alone, and write guards see through in-project symlinks.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
