/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.3',
  title: 'ToolFlow api() & safer ACP settings',
  summary:
    'WrongStack 1.8.3 lets ToolFlow scripts look up tool signatures on demand, primes delegated subagents with a task-scoped API index, warns about MCP tools strict providers would reject, and keeps WebUI ACP settings writes from overwriting a profile.',
  socialDescription:
    'WrongStack 1.8.3 adds ToolFlow api() discovery, task-primed ToolFlow for subagents, MCP declarability warnings, safer ACP settings writes and WebUI touch and narrow-width polish.',
  cards: [
    {
      title: 'ToolFlow api()',
      body: 'Inside tool_script, api() lists namespaces and api("git") or api("diff") returns exact signatures, so scripts fetch what they need instead of carrying every schema.',
      href: '/changelog',
      linkLabel: 'Read 1.8.3 notes',
    },
    {
      title: 'Primed subagents',
      body: 'A delegated subagent with tool_script starts with the namespace index plus the signatures most relevant to its task.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Safer settings',
      body: 'WebUI ACP settings writes use the shared profile rules and fail closed, and MCP connections name tools that strict providers would reject.',
      href: '/acp',
      linkLabel: 'Explore ACP',
    },
  ],
} as const;
