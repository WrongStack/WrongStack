/** Curated public release copy; the version guard requires a refresh on every release. */
export const releaseHighlights = {
  version: '1.8.20',
  title: 'Agora mail now wakes WrongStack',
  summary:
    'An idle run started by Agora answers its direct mail and reconnects by itself. Opening WrongStack is lighter, and the terminal handles queued messages, Esc and Ctrl+C as you expect.',
  socialDescription:
    'WrongStack 1.8.20 wakes idle runs for Agora mail, stops launching ACP agents at startup and fixes queued messages, Esc and Ctrl+C in the terminal.',
  cards: [
    {
      title: 'Mail that gets answered',
      body: 'Direct Agora mail starts a turn in an idle run. Edit and shell tools work without a claimed card, and a lost connection comes back by itself.',
      href: '/changelog',
      linkLabel: 'Read 1.8.20 notes',
    },
    {
      title: 'A lighter launch',
      body: 'Opening the TUI, WebUI or Desktop no longer starts every installed ACP agent. Models and modes are read when you select one.',
      href: '/changelog',
      linkLabel: 'See what changed',
    },
    {
      title: 'A steadier terminal',
      body: 'Late queued messages are sent, the first Ctrl+C stops the run, and destructive SDD board keys ask first.',
      href: '/changelog',
      linkLabel: 'Explore terminal fixes',
    },
  ],
} as const;
