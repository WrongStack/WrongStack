/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.7.32',
  title: 'See what your agent is waiting for.',
  summary:
    'The monitors and timers an agent starts now show above the composer in the WebUI, Desktop and VibeUI, with a Stop button, and each notice the agent receives appears in the transcript. A prompt rail jumps between your own prompts, and Desktop engines on macOS take the login shell PATH so MCP servers connect.',
  socialDescription:
    'WrongStack 1.7.32: agent watches and timers on every surface, a prompt rail to jump between your prompts, and Desktop MCP servers that start on macOS.',
  cards: [
    {
      title: 'Agent watches',
      body: 'Watches and timers with the time left, their command and recent notices, and Stop. The agent is told when you stop one.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'Prompt rail',
      body: 'One tick per prompt you wrote on the conversation edge; choose one to jump back to it, by mouse or keyboard.',
      href: '/interfaces',
      linkLabel: 'See the interfaces',
    },
    {
      title: 'MCP on macOS Desktop',
      body: 'Engines take the login shell PATH, so npx, uvx and bunx MCP servers start when the app opens from Finder or the Dock.',
      href: '/getting-started',
      linkLabel: 'Upgrade your installation',
    },
  ],
} as const;
