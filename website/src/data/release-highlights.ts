/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.1',
  title: 'ACP Doctor, ToolFlow v2 & terminal protocols',
  summary:
    'WrongStack 1.8.1 adds ACP Clients & Doctor, ToolFlow v2 with helper models and expanded schema coercion, OSC 7501/7577 terminal protocols, a faux-model plugin testing harness, and unloaded local GGUF discovery.',
  socialDescription:
    'WrongStack 1.8.1 adds ACP Clients & Doctor, ToolFlow v2, OSC 7501/7577 terminal protocols, @wrongstack/plugin-sdk/testing, api.appendUsage(), Windows Git Bash env transport, and unloaded GGUF model discovery.',
  cards: [
    {
      title: 'ACP Clients & Doctor',
      body: 'Discover, install, verify logins and run live handshake probes for ACP agents across CLI, WebUI and Desktop.',
      href: '/acp',
      linkLabel: 'Explore ACP',
    },
    {
      title: 'ToolFlow v2 & Plugin Testing',
      body: 'Call helper models and auto-parsed JSON tools inside QuickJS scripts, and test plugins end-to-end with @wrongstack/plugin-sdk/testing and api.appendUsage().',
      href: '/plugins',
      linkLabel: 'See plugins',
    },
    {
      title: 'Terminal Protocols & Local GGUF',
      body: 'OSC 7501 status, OSC 7577 signed resume, Windows Git Bash env transport, idle cache warming, mcp.schema.json and unloaded llama.cpp GGUF discovery.',
      href: '/changelog',
      linkLabel: 'Read 1.8.1 notes',
    },
  ],
} as const;
