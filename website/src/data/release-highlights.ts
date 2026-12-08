/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.5',
  title: 'Export HTML in the WebUI & 1.8.4 fixes',
  summary:
    'Download a session report from the WebUI with one click, keep provider keys out of the Tailscale check, and keep Esc visible in the TUI sign-in panel. Also includes an audit round of MCP, ACP permission, worktree, Loom and WebUI shutdown fixes, and everything from 1.8.4.',
  socialDescription:
    'WrongStack 1.8.5 adds a one-click HTML export in the WebUI session inspector and fixes the 1.8.4 release gate: a filtered Tailscale environment and a visible Esc in the TUI sign-in panel.',
  cards: [
    {
      title: 'Export HTML in the WebUI',
      body: 'Download the self-contained session report from the session inspector, with its searchable timeline and collapsible tool cards.',
      href: '/changelog',
      linkLabel: 'Read 1.8.5 notes',
    },
    {
      title: 'Modern MCP',
      body: 'Choose strict modern negotiation and set a per-server time limit before slow calls move into the background.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'Plugin updates',
      body: 'Update managed plugins from the CLI and see what changed between the installed and newer versions.',
      href: '/changelog',
      linkLabel: 'Explore the release',
    },
  ],
} as const;
